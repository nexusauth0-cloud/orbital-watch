import { execFileSync } from "node:child_process";

/** Applies the schema and resets deterministic fixtures before browser tests. */
export default function globalSetup() {
  const env = { ...process.env, PG_SCHEMA: process.env.E2E_PG_SCHEMA ?? "orbital_watch_e2e" };
  execFileSync(process.execPath, ["scripts/migrate.mjs"], {
    cwd: process.cwd(),
    env,
    stdio: "inherit",
  });
  execFileSync(process.execPath, ["tests/e2e/seed.mjs"], {
    cwd: process.cwd(),
    env,
    stdio: "inherit",
  });
}
