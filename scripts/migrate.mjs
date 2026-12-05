import { readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { connectionConfig } from "./db-config.mjs";
import { loadLocalEnv } from "./load-env.mjs";

loadLocalEnv();

const { Client } = pg;
const schemaName = process.env.PG_SCHEMA ?? "public";
if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schemaName)) {
  throw new Error("PG_SCHEMA must be a simple SQL identifier");
}

const pooled = process.env.DATABASE_URL;
const unpooled = process.env.DATABASE_URL_UNPOOLED;
const candidates = [...new Set([unpooled, pooled].filter(Boolean))];
if (candidates.length === 0) {
  throw new Error("DATABASE_URL or DATABASE_URL_UNPOOLED is required to migrate");
}

async function connect() {
  let lastError;
  for (const connectionString of candidates) {
    const client = new Client(await connectionConfig(connectionString, "orbital-watch-migrate"));
    try {
      await client.connect();
      return client;
    } catch (error) {
      lastError = error;
      await client.end().catch(() => {});
    }
  }
  throw lastError;
}

const migrations = [
  { version: 1, file: "lib/data/db/schema.sql" },
  { version: 2, file: "lib/data/db/schema-v2.sql" },
];

const client = await connect();

try {
  if (schemaName !== "public") {
    await client.query(`CREATE SCHEMA IF NOT EXISTS ${schemaName}`);
    // Include public so shared extension operator classes (pg_trgm) resolve.
    await client.query(`SET search_path TO ${schemaName}, public`);
  }
  await client.query("BEGIN");
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version integer PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  for (const migration of migrations) {
    const existing = await client.query("SELECT version FROM schema_migrations WHERE version = $1", [
      migration.version,
    ]);
    if (existing.rowCount !== 0) {
      console.log(`Schema version ${migration.version} already applied`);
      continue;
    }
    const sql = readFileSync(path.join(process.cwd(), migration.file), "utf8");
    await client.query(sql);
    await client.query("INSERT INTO schema_migrations (version) VALUES ($1)", [migration.version]);
    console.log(`Applied schema version ${migration.version}`);
  }
  await client.query("COMMIT");
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  throw error;
} finally {
  await client.end();
}
