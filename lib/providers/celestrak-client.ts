import https from "node:https";
import type { IncomingHttpHeaders } from "node:http";
import { gunzipSync, inflateSync } from "node:zlib";
import { CONFIG, isValidGroup } from "@/lib/config";
import { getProviderCacheRepository } from "@/lib/data/repositories";
import { parseGpCsv, parseSatcatCsv, type GpPayload, type SatcatRecord } from "@/lib/providers/csv";
import type { ProviderFailureKind } from "@/lib/types";

export { parseSatcatCsv, type SatcatRecord };
export type { GpPayload };

export interface FetchResult<T> {
  data: T;
  fetchedAt: string;
  cached: boolean;
  error: string | null;
  failureKind: ProviderFailureKind;
  httpStatus: number | null;
  bytes: number;
  cacheAgeMs: number | null;
  /** Record count in the previous cached copy, when one existed. */
  expected: number | null;
  note: string | null;
}

interface CacheEnvelope<T> {
  fetchedAt: string;
  data: T;
}

interface HttpResponse {
  status: number;
  headers: IncomingHttpHeaders;
  body: string;
  bytes: number;
  complete: boolean;
}

export interface FetchOptions {
  /** Absolute epoch milliseconds after which no new provider request may start. */
  deadlineAt?: number;
}

export class ProviderHttpError extends Error {
  readonly status: number;
  readonly body: string;
  readonly retryAfterMs: number | null;

  constructor(status: number, body: string, retryAfterMs: number | null = null) {
    super(`Provider returned HTTP ${status}`);
    this.name = "ProviderHttpError";
    this.status = status;
    this.body = body;
    this.retryAfterMs = retryAfterMs;
  }
}

export class ProviderNotModifiedError extends Error {
  readonly status = 403;
  readonly lastDownloadAt: Date | null;

  constructor(lastDownloadAt: Date | null, message: string) {
    super(message);
    this.name = "ProviderNotModifiedError";
    this.lastDownloadAt = lastDownloadAt;
  }
}

export class ProviderTimeoutError extends Error {
  constructor(message = "Provider timed out") {
    super(message);
    this.name = "ProviderTimeoutError";
  }
}

export class ProviderTruncatedError extends Error {
  constructor(message = "Provider response was truncated") {
    super(message);
    this.name = "ProviderTruncatedError";
  }
}

export class ProviderValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProviderValidationError";
  }
}

function providerMessage(error: unknown): string {
  if (error instanceof ProviderTimeoutError) return "Provider timed out";
  if (error instanceof ProviderTruncatedError) return error.message.slice(0, 200);
  if (error instanceof ProviderNotModifiedError) return error.message.slice(0, 200);
  if (error instanceof ProviderValidationError) return error.message.slice(0, 200);
  if (error instanceof ProviderHttpError) {
    const body = error.body.trim();
    if (body && !body.startsWith("<") && body.length <= 200) {
      return `Provider returned HTTP ${error.status}: ${body.replace(/\s+/g, " ")}`;
    }
    return `Provider returned HTTP ${error.status}`;
  }
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") return "Provider timed out";
    if (/fetch failed/i.test(error.message)) return "Provider network request failed";
    return error.message.slice(0, 200);
  }
  return "Unknown provider error";
}

function failureKind(error: unknown): ProviderFailureKind {
  if (error instanceof ProviderNotModifiedError) return "not-modified";
  if (error instanceof ProviderTimeoutError) return "timeout";
  if (error instanceof ProviderTruncatedError) return "truncated-response";
  if (error instanceof ProviderValidationError) return "incomplete-payload";
  if (error instanceof ProviderHttpError) {
    if (error.status === 429) return "rate-limited";
    if (error.status === 403) return "rate-limited";
    return "http-error";
  }
  if (error instanceof SyntaxError) return "invalid-payload";
  return "network";
}

function httpStatus(error: unknown): number | null {
  return error instanceof ProviderHttpError || error instanceof ProviderNotModifiedError
    ? error.status
    : null;
}

export function providerErrorMessage(error: unknown): string {
  return providerMessage(error);
}

export function classifyProviderFailure(error: unknown): ProviderFailureKind {
  return failureKind(error);
}

export function providerHttpStatus(error: unknown): number | null {
  return httpStatus(error);
}

/**
 * All URLs are constructed from a fixed allow-listed origin and validated group
 * names; callers can never supply an arbitrary URL (SSRF protection).
 */
export function buildCelesTrakUrl(pathname: string, params: Record<string, string>): string {
  const origin = new URL(CONFIG.provider.baseUrl);
  if (origin.protocol !== "https:" || origin.hostname !== "celestrak.org") {
    throw new Error("Provider origin is not allow-listed");
  }
  if (!["/NORAD/elements/gp.php", "/pub/satcat.csv"].includes(pathname)) {
    throw new Error("Provider path is not allow-listed");
  }
  const url = new URL(pathname, origin);
  for (const [key, value] of Object.entries(params)) {
    if (!["GROUP", "FORMAT"].includes(key)) throw new Error("Unsupported provider parameter");
    url.searchParams.set(key, value);
  }
  return url.toString();
}

async function readCache<T>(key: string): Promise<CacheEnvelope<T> | null> {
  try {
    const entry = await getProviderCacheRepository().get<CacheEnvelope<T>>(key);
    return entry ? entry.data : null;
  } catch {
    return null;
  }
}

async function readCacheMetadata(key: string): Promise<{ fetchedAt: string; records: number | null } | null> {
  try {
    return await getProviderCacheRepository().getMetadata(key);
  } catch {
    return null;
  }
}

async function writeCache<T>(key: string, payload: CacheEnvelope<T>): Promise<void> {
  await getProviderCacheRepository().set(key, payload, payload.fetchedAt);
}

function assertAllowedUrl(url: URL): void {
  const origin = new URL(CONFIG.provider.baseUrl);
  if (url.protocol !== "https:" || url.hostname !== origin.hostname || url.port !== origin.port) {
    throw new Error("Provider URL is not allow-listed");
  }
}

const providerAgent = new https.Agent({ keepAlive: true, maxSockets: 8 });

/**
 * CelesTrak's TLS endpoint is not compatible with Node's default TLS 1.3
 * handshake, so the server client pins TLS 1.2 and IPv4 explicitly. A total
 * deadline (not just a socket-idle timeout) prevents a slow provider response
 * from consuming the whole serverless function budget.
 */
function httpsGet(urlString: string, deadlineMs: number, redirects = 0): Promise<HttpResponse> {
  const url = new URL(urlString);
  assertAllowedUrl(url);
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer: NodeJS.Timeout | null = null;
    const finish = (callback: () => void): void => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      callback();
    };
    const request = https.get(
      url,
      {
        family: 4,
        maxVersion: "TLSv1.2",
        timeout: Math.max(1, deadlineMs),
        agent: providerAgent,
        headers: {
          "User-Agent": CONFIG.provider.userAgent,
          Accept: "*/*",
          "Accept-Encoding": "gzip, deflate",
        },
      },
      (response) => {
        const status = response.statusCode ?? 0;
        if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
          response.resume();
          if (redirects >= 3) {
            finish(() => reject(new ProviderHttpError(status, "Provider redirected too many times")));
            return;
          }
          httpsGet(new URL(response.headers.location, url).toString(), deadlineMs, redirects + 1).then(
            (value) => finish(() => resolve(value)),
            (error) => finish(() => reject(error)),
          );
          return;
        }

        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer | string) => {
          chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
        });
        response.on("aborted", () => {
          finish(() => reject(new ProviderTruncatedError("Provider response was interrupted")));
        });
        response.on("error", (error) => {
          finish(() => reject(error));
        });
        response.on("end", () => {
          const wireBytes = chunks.reduce((total, chunk) => total + chunk.length, 0);
          const declaredLength = Number(response.headers["content-length"] ?? "");
          if (!response.complete || (Number.isFinite(declaredLength) && declaredLength > 0 && wireBytes < declaredLength)) {
            finish(() =>
              reject(
                new ProviderTruncatedError(
                  `Provider response was truncated (${wireBytes} of ${Number.isFinite(declaredLength) ? declaredLength : "unknown"} bytes)`,
                ),
              ),
            );
            return;
          }
          let buffer = Buffer.concat(chunks);
          const encoding = String(response.headers["content-encoding"] ?? "").toLowerCase();
          try {
            if (encoding === "gzip") buffer = gunzipSync(buffer);
            else if (encoding === "deflate") buffer = inflateSync(buffer);
          } catch {
            finish(() => reject(new ProviderTruncatedError("Provider response could not be decompressed")));
            return;
          }
          finish(() =>
            resolve({
              status,
              headers: response.headers,
              body: buffer.toString("utf8"),
              bytes: wireBytes,
              complete: response.complete,
            }),
          );
        });
      },
    );
    timer = setTimeout(() => {
      request.destroy(new ProviderTimeoutError(`Provider request exceeded ${deadlineMs}ms`));
    }, Math.max(1, deadlineMs));
    request.on("timeout", () => request.destroy(new ProviderTimeoutError()));
    request.on("error", (error) => {
      finish(() => reject(error));
    });
  });
}

function parseRetryAfter(value: string | string[] | undefined): number | null {
  if (!value) return null;
  const raw = Array.isArray(value) ? value[0] : value;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(raw);
  if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  return null;
}

function parseNotModified(body: string): Date | null | undefined {
  const match =
    /GP data has not updated since your last successful[\s\S]*?download of GROUP=[A-Za-z0-9_-]+ at (\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) UTC/i.exec(
      body,
    );
  if (!match) return undefined;
  const parsed = Date.parse(`${match[1].replace(" ", "T")}Z`);
  return Number.isFinite(parsed) ? new Date(parsed) : null;
}

/** Exposed for tests: distinguishes CelesTrak's not-modified notice from a block. */
export function parseNotModifiedNotice(body: string): Date | null | undefined {
  return parseNotModified(body);
}

async function fetchWithRetry(url: string, deadlineAt: number, requestDeadlineMs: number): Promise<string> {
  let lastError: unknown;
  for (let attempt = 0; attempt < CONFIG.provider.maxAttempts; attempt++) {
    const remaining = deadlineAt - Date.now();
    if (remaining <= 0) throw new ProviderTimeoutError("Synchronization deadline exceeded before provider request");
    try {
      const response = await httpsGet(url, Math.min(requestDeadlineMs, remaining));
      if (response.status === 403) {
        const lastDownloadAt = parseNotModified(response.body);
        if (lastDownloadAt !== undefined) {
          throw new ProviderNotModifiedError(
            lastDownloadAt,
            lastDownloadAt
              ? `Provider reports no update since ${lastDownloadAt.toISOString()}`
              : "Provider reports no update since the last successful download",
          );
        }
        throw new ProviderHttpError(403, response.body);
      }
      if (response.status === 429) {
        throw new ProviderHttpError(429, response.body, parseRetryAfter(response.headers["retry-after"]));
      }
      if (response.status < 200 || response.status >= 300) {
        throw new ProviderHttpError(response.status, response.body);
      }
      return response.body;
    } catch (error) {
      lastError = error;
      // CelesTrak explicitly asks clients to stop on 403/404; retrying makes
      // temporary blocks worse and cannot change the result.
      if (error instanceof ProviderNotModifiedError) throw error;
      if (error instanceof ProviderHttpError) {
        if (error.status === 403 || error.status === 404) throw error;
        if (error.status === 429) {
          const wait = error.retryAfterMs ?? CONFIG.provider.retryDelayMs;
          if (wait > 10_000 || Date.now() + wait + 1_000 >= deadlineAt) throw error;
          await new Promise((resolve) => setTimeout(resolve, wait));
          continue;
        }
        if (error.status >= 400 && error.status < 500) throw error;
      }
      if (attempt + 1 < CONFIG.provider.maxAttempts) {
        const delay = Math.min(
          CONFIG.provider.retryDelayMs * 2 ** attempt + Math.floor(Math.random() * 250),
          Math.max(1, deadlineAt - Date.now() - 1),
        );
        if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }
  throw lastError;
}

function makeResult<T>(
  cache: CacheEnvelope<T>,
  cached: boolean,
  error: string | null,
  kind: ProviderFailureKind,
  status: number | null,
  bytes: number,
  ageMs: number | null,
  expected: number | null,
  note: string | null,
): FetchResult<T> {
  return {
    data: cache.data,
    fetchedAt: cache.fetchedAt,
    cached,
    error,
    failureKind: kind,
    httpStatus: status,
    bytes,
    cacheAgeMs: ageMs,
    expected,
    note,
  };
}

function cacheIsCurrent(cacheFetchedAt: string, lastDownloadAt: Date | null): boolean {
  if (!lastDownloadAt) return true;
  return Date.parse(cacheFetchedAt) >= lastDownloadAt.getTime() - 60_000;
}

function ageOf(fetchedAt: string): number | null {
  const parsed = Date.parse(fetchedAt);
  return Number.isFinite(parsed) ? Math.max(0, Date.now() - parsed) : null;
}

async function getResource<T>(
  key: string,
  url: string,
  parse: (text: string) => T,
  options: {
    deadlineAt: number;
    requestDeadlineMs: number;
    maxAgeMs: number;
    count?: (data: T) => number;
    validate?: (data: T, previousCount: number | null) => string | null;
  },
): Promise<FetchResult<T>> {
  const metadata = await readCacheMetadata(key);
  const metaAgeMs = metadata ? ageOf(metadata.fetchedAt) : null;
  const expected = metadata?.records ?? null;
  let cache: CacheEnvelope<T> | null = null;
  let cacheLoaded = false;

  const loadCache = async (): Promise<CacheEnvelope<T> | null> => {
    if (cacheLoaded) return cache;
    cacheLoaded = true;
    cache = await readCache<T>(key);
    return cache;
  };

  if (metadata && metaAgeMs !== null && metaAgeMs >= 0 && metaAgeMs < options.maxAgeMs) {
    const fresh = await loadCache();
    if (fresh) {
      return makeResult(
        fresh,
        true,
        null,
        "none",
        null,
        0,
        ageOf(fresh.fetchedAt),
        expected ?? (options.count ? options.count(fresh.data) : null),
        "Served from fresh cache",
      );
    }
    // If the payload read failed, fall through to the provider rather than
    // treating a fresh metadata row as usable data.
  }

  try {
    const body = await fetchWithRetry(url, options.deadlineAt, options.requestDeadlineMs);
    let data: T;
    try {
      data = parse(body);
    } catch (error) {
      if (error instanceof SyntaxError && /unterminated|unexpected end of json|end of data/i.test(error.message)) {
        throw new ProviderTruncatedError(`Provider response was truncated: ${error.message.slice(0, 160)}`);
      }
      throw new ProviderValidationError(providerMessage(error));
    }
    const problem = options.validate?.(data, expected) ?? null;
    if (problem) throw new ProviderValidationError(problem);

    const fetchedAt = new Date().toISOString();
    try {
      await writeCache(key, { fetchedAt, data });
    } catch {
      // A cache write failure must not discard a successful provider response.
    }
    return makeResult(
      { fetchedAt, data },
      false,
      null,
      "none",
      200,
      Buffer.byteLength(body),
      0,
      expected ?? (options.count ? options.count(data) : null),
      null,
    );
  } catch (error) {
    const fallback = await loadCache();
    if (error instanceof ProviderNotModifiedError) {
      if (fallback && cacheIsCurrent(fallback.fetchedAt, error.lastDownloadAt)) {
        return makeResult(
          fallback,
          true,
          null,
          "not-modified",
          403,
          0,
          ageOf(fallback.fetchedAt),
          expected ?? (options.count ? options.count(fallback.data) : null),
          error.message,
        );
      }
      if (fallback) {
        return makeResult(
          fallback,
          true,
          `Provider reports a newer download at ${error.lastDownloadAt?.toISOString() ?? "an unknown time"}; the cached copy is older.`,
          "not-modified",
          403,
          0,
          ageOf(fallback.fetchedAt),
          expected ?? (options.count ? options.count(fallback.data) : null),
          "Served the last valid cached copy, but it predates the provider's latest download.",
        );
      }
      throw error;
    }
    if (fallback) {
      return makeResult(
        fallback,
        true,
        providerMessage(error),
        failureKind(error),
        httpStatus(error),
        0,
        ageOf(fallback.fetchedAt),
        expected ?? (options.count ? options.count(fallback.data) : null),
        "Served the last valid cached copy because the provider request failed.",
      );
    }
    throw error;
  }
}

/** Exposed for tests: rejects implausibly small or malformed GP replacements. */
export function validateGpPayload(
  group: string,
  data: GpPayload,
  previousCount: number | null,
): string | null {
  if (data.records.length === 0) {
    return `${group}: provider returned no usable records`;
  }
  if (previousCount !== null && previousCount >= 50 && data.records.length < previousCount * 0.5) {
    return `${group}: provider returned ${data.records.length} records versus ${previousCount} previously; refusing an incomplete replacement`;
  }
  if (data.total >= 20 && data.rejected / data.total > 0.2) {
    return `${group}: ${data.rejected} of ${data.total} records were invalid; refusing an unreliable replacement`;
  }
  if (data.duplicates > 0 && data.duplicates / Math.max(1, data.total) > 0.05) {
    return `${group}: ${data.duplicates} duplicate NORAD identifiers in the provider response`;
  }
  return null;
}

export function fetchGpGroup(group: string, options: FetchOptions = {}): Promise<FetchResult<GpPayload>> {
  if (!isValidGroup(group)) throw new Error(`Unsupported GP group: ${group}`);
  const url = buildCelesTrakUrl("/NORAD/elements/gp.php", { GROUP: group, FORMAT: "CSV" });
  return getResource(`gp-${group}`, url, parseGpCsv, {
    deadlineAt: options.deadlineAt ?? Date.now() + CONFIG.provider.syncBudgetMs,
    requestDeadlineMs: CONFIG.provider.requestDeadlineMs,
    maxAgeMs: CONFIG.provider.refreshHours * 3_600_000,
    count: (data) => data.records.length,
    validate: (data, previousCount) => validateGpPayload(group, data, previousCount),
  });
}

export function fetchSatcat(options: FetchOptions = {}): Promise<FetchResult<SatcatRecord[]>> {
  const url = buildCelesTrakUrl("/pub/satcat.csv", {});
  return getResource("satcat", url, parseSatcatCsv, {
    deadlineAt: options.deadlineAt ?? Date.now() + CONFIG.provider.syncBudgetMs,
    requestDeadlineMs: CONFIG.provider.satcatDeadlineMs,
    maxAgeMs: CONFIG.provider.satcatRefreshHours * 3_600_000,
    count: (data) => data.length,
    validate: (data, previousCount) => {
      if (data.length === 0) return "SATCAT: provider returned no usable records";
      if (previousCount !== null && previousCount >= 100 && data.length < previousCount * 0.5) {
        return `SATCAT: provider returned ${data.length} records versus ${previousCount} previously; refusing an incomplete replacement`;
      }
      return null;
    },
  });
}
