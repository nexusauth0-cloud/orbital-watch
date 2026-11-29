import { lookup } from "node:dns/promises";

function isLocal(hostname) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

/** pg cannot pin IPv4 itself; resolve A records and keep TLS SNI on the hostname. */
export async function connectionConfig(connectionString, applicationName) {
  const url = new URL(connectionString);
  const base = {
    user: decodeURIComponent(url.username),
    password: url.password ? decodeURIComponent(url.password) : undefined,
    database: decodeURIComponent(url.pathname.slice(1)),
    port: Number(url.port || 5432),
    application_name: applicationName,
    connectionTimeoutMillis: 10_000,
  };
  if (isLocal(url.hostname)) return { ...base, host: url.hostname };
  const addresses = await lookup(url.hostname, { family: 4, all: true });
  if (!addresses.length) throw new Error("No IPv4 address for database host");
  return {
    ...base,
    host: addresses[0].address,
    ssl: { rejectUnauthorized: true, servername: url.hostname },
  };
}
