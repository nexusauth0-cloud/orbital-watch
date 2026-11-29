import { lookup } from "node:dns/promises";
import type { ClientConfig } from "pg";

/** Local connection strings are used as-is; remote hosts are pinned to IPv4. */
function isLocal(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

/**
 * Neon exposes AAAA records that are unreachable from some environments. `pg`
 * cannot pass `family`/`autoSelectFamily` to `net`, so resolve the hostname to
 * an A record ourselves and preserve TLS SNI via `ssl.servername`.
 */
export async function connectionConfig(
  connectionString: string,
  applicationName: string,
  searchPath?: string,
): Promise<ClientConfig> {
  const url = new URL(connectionString);
  const base: ClientConfig = {
    user: decodeURIComponent(url.username),
    password: url.password ? decodeURIComponent(url.password) : undefined,
    database: decodeURIComponent(url.pathname.slice(1)),
    port: Number(url.port || 5432),
    application_name: applicationName,
    connectionTimeoutMillis: 10_000,
  };
  if (searchPath) base.options = `-c search_path=${searchPath}`;

  if (isLocal(url.hostname)) {
    return { ...base, host: url.hostname };
  }

  const addresses = await lookup(url.hostname, { family: 4, all: true });
  if (addresses.length === 0) throw new Error("No IPv4 address for database host");
  return {
    ...base,
    host: addresses[0].address,
    // Neon requires TLS; verification and SNI must use the original hostname.
    ssl: { rejectUnauthorized: true, servername: url.hostname },
  };
}
