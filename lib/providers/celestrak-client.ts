import { promises as fs } from "node:fs";
import https from "node:https";
import path from "node:path";
import { CONFIG, isValidGroup } from "@/lib/config";
import { parseGpResponse, type GpRecord } from "@/lib/providers/schema";

export interface FetchResult<T> {
  data: T;
  fetchedAt: string;
  cached: boolean;
  error: string | null;
}

interface CacheEnvelope<T> {
  fetchedAt: string;
  data: T;
}

function providerMessage(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") return "Provider timed out";
    if (/fetch failed/i.test(error.message)) return "Provider network request failed";
    return error.message.slice(0, 200);
  }
  return "Unknown provider error";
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

async function readCache<T>(file: string): Promise<CacheEnvelope<T> | null> {
  try {
    return JSON.parse(await fs.readFile(file, "utf8")) as CacheEnvelope<T>;
  } catch {
    return null;
  }
}

async function writeCache<T>(file: string, payload: CacheEnvelope<T>): Promise<void> {
  const temp = `${file}.${process.pid}.tmp`;
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(temp, JSON.stringify(payload), "utf8");
  await fs.rename(temp, file);
}

function assertAllowedUrl(url: URL): void {
  const origin = new URL(CONFIG.provider.baseUrl);
  if (url.protocol !== "https:" || url.hostname !== origin.hostname || url.port !== origin.port) {
    throw new Error("Provider URL is not allow-listed");
  }
}

/**
 * CelesTrak's TLS endpoint is not compatible with Node's default TLS 1.3
 * handshake, so the server client pins TLS 1.2 and IPv4 explicitly.
 */
function httpsGet(urlString: string, redirects = 0): Promise<{ status: number; body: string }> {
  const url = new URL(urlString);
  assertAllowedUrl(url);
  return new Promise((resolve, reject) => {
    const request = https.get(
      url,
      {
        family: 4,
        maxVersion: "TLSv1.2",
        timeout: CONFIG.provider.timeoutMs,
        headers: {
          "User-Agent": CONFIG.provider.userAgent,
          Accept: "*/*",
        },
      },
      (response) => {
        const status = response.statusCode ?? 0;
        if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
          response.resume();
          if (redirects >= 3) {
            reject(new Error("Provider redirected too many times"));
            return;
          }
          httpsGet(new URL(response.headers.location, url).toString(), redirects + 1).then(resolve, reject);
          return;
        }
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          body += chunk;
        });
        response.on("end", () => resolve({ status, body }));
        response.on("error", reject);
      },
    );
    request.on("timeout", () => request.destroy(new Error("Provider timed out")));
    request.on("error", reject);
  });
}

async function fetchWithRetry(url: string): Promise<string> {
  let lastError: unknown;
  for (let attempt = 0; attempt < CONFIG.provider.maxAttempts; attempt++) {
    try {
      const response = await httpsGet(url);
      if (response.status < 200 || response.status >= 300) {
        const error = new Error(`Provider returned HTTP ${response.status}`) as Error & {
          status?: number;
        };
        error.status = response.status;
        throw error;
      }
      return response.body;
    } catch (error) {
      lastError = error;
      const status = (error as { status?: number }).status;
      // 4xx responses (including CelesTrak's rate-limit 403) are not retryable.
      if (status && status >= 400 && status < 500) break;
      if (attempt + 1 < CONFIG.provider.maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, CONFIG.provider.retryDelayMs));
      }
    }
  }
  throw lastError;
}

function cacheDir(): string {
  return path.join(process.cwd(), ".data", "provider-cache");
}

async function getResource<T>(
  key: string,
  url: string,
  parse: (text: string) => T,
): Promise<FetchResult<T>> {
  const file = path.join(cacheDir(), `${key}.json`);
  const cache = await readCache<T>(file);
  const maxAgeMs = CONFIG.provider.refreshHours * 3_600_000;
  const fresh = cache && Date.now() - Date.parse(cache.fetchedAt) < maxAgeMs;

  if (fresh) return { data: cache.data, fetchedAt: cache.fetchedAt, cached: true, error: null };

  try {
    const text = await fetchWithRetry(url);
    const data = parse(text);
    const fetchedAt = new Date().toISOString();
    await writeCache(file, { fetchedAt, data });
    return { data, fetchedAt, cached: false, error: null };
  } catch (error) {
    if (cache) {
      // Provider failure: serve the last successful payload, explicitly marked stale.
      return {
        data: cache.data,
        fetchedAt: cache.fetchedAt,
        cached: true,
        error: providerMessage(error),
      };
    }
    throw new Error(providerMessage(error));
  }
}

export function fetchGpGroup(
  group: string,
): Promise<FetchResult<{ records: GpRecord[]; rejected: number }>> {
  if (!isValidGroup(group)) throw new Error(`Unsupported GP group: ${group}`);
  const url = buildCelesTrakUrl("/NORAD/elements/gp.php", { GROUP: group, FORMAT: "json" });
  return getResource(`gp-${group}`, url, (text) => {
    const json: unknown = JSON.parse(text);
    const message = typeof json === "string" ? json : null;
    if (message) throw new Error(`CelesTrak rejected query: ${message.slice(0, 160)}`);
    return parseGpResponse(json);
  });
}

export interface SatcatRecord {
  OBJECT_NAME: string;
  OBJECT_ID: string;
  NORAD_CAT_ID: number;
  OBJECT_TYPE: string;
  OPS_STATUS_CODE: string;
  OWNER: string;
  LAUNCH_DATE: string;
  LAUNCH_SITE: string;
  DECAY_DATE: string;
  PERIOD: string;
  INCLINATION: string;
  APOGEE: string;
  PERIGEE: string;
  RCS: string;
  DATA_STATUS_CODE: string;
  ORBIT_CENTER: string;
  ORBIT_TYPE: string;
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

export function parseSatcatCsv(text: string): SatcatRecord[] {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error("SATCAT response was empty");
  const header = rows[0].map((h) => h.trim().toUpperCase());
  const required = ["NORAD_CAT_ID", "OBJECT_TYPE"];
  if (!required.every((key) => header.includes(key))) {
    throw new Error("SATCAT response had an unexpected schema");
  }
  const records: SatcatRecord[] = [];
  for (const cells of rows.slice(1)) {
    const raw = Object.fromEntries(header.map((key, index) => [key, cells[index] ?? ""]));
    const id = Number(raw.NORAD_CAT_ID);
    if (!Number.isInteger(id) || id <= 0) continue;
    records.push({
      OBJECT_NAME: raw.OBJECT_NAME ?? "",
      OBJECT_ID: raw.OBJECT_ID ?? "",
      NORAD_CAT_ID: id,
      OBJECT_TYPE: raw.OBJECT_TYPE ?? "",
      OPS_STATUS_CODE: raw.OPS_STATUS_CODE ?? "",
      OWNER: raw.OWNER ?? "",
      LAUNCH_DATE: raw.LAUNCH_DATE ?? "",
      LAUNCH_SITE: raw.LAUNCH_SITE ?? "",
      DECAY_DATE: raw.DECAY_DATE ?? "",
      PERIOD: raw.PERIOD ?? "",
      INCLINATION: raw.INCLINATION ?? "",
      APOGEE: raw.APOGEE ?? "",
      PERIGEE: raw.PERIGEE ?? "",
      RCS: raw.RCS ?? "",
      DATA_STATUS_CODE: raw.DATA_STATUS_CODE ?? "",
      ORBIT_CENTER: raw.ORBIT_CENTER ?? "",
      ORBIT_TYPE: raw.ORBIT_TYPE ?? "",
    });
  }
  if (records.length === 0) throw new Error("SATCAT response contained no valid records");
  return records;
}

export function fetchSatcat(): Promise<FetchResult<SatcatRecord[]>> {
  const url = buildCelesTrakUrl("/pub/satcat.csv", {});
  return getResource("satcat", url, parseSatcatCsv);
}
