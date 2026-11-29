import { readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { loadLocalEnv } from "./load-env.mjs";

loadLocalEnv();

const { Client } = pg;
const schemaName = process.env.PG_SCHEMA ?? "public";
if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schemaName)) {
  throw new Error("PG_SCHEMA must be a simple SQL identifier");
}

const connectionString = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL or DATABASE_URL_UNPOOLED is required to migrate");
}

const sql = readFileSync(path.join(process.cwd(), "lib/data/db/schema.sql"), "utf8");
const local = /localhost|127\.0\.0\.1|::1/.test(new URL(connectionString).hostname);
const client = new Client({
  connectionString,
  ssl: local ? undefined : { rejectUnauthorized: true },
  family: local ? undefined : 4,
  application_name: "orbital-watch-migrate",
});

try {
  await client.connect();
  if (schemaName !== "public") {
    await client.query(`CREATE SCHEMA IF NOT EXISTS ${schemaName}`);
    await client.query(`SET search_path TO ${schemaName}`);
  }
  await client.query("BEGIN");
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version integer PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  const existing = await client.query("SELECT version FROM schema_migrations WHERE version = 1");
  if (existing.rowCount === 0) {
    await client.query(sql);
    await client.query("INSERT INTO schema_migrations (version) VALUES (1)");
    console.log("Applied schema version 1");
  } else {
    console.log("Schema version 1 already applied");
  }
  await client.query("COMMIT");
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  await client.end();
}
