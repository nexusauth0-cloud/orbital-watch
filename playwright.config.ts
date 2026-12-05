import { defineConfig, devices } from "@playwright/test";

const schema = process.env.E2E_PG_SCHEMA ?? "orbital_watch_e2e";
const port = Number(process.env.E2E_PORT ?? 3100);

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.ts",
  testIgnore: "**/db-error.spec.ts",
  globalSetup: "./tests/e2e/global-setup.mjs",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://localhost:${port}`,
    trace: "retain-on-failure",
  },
  webServer: {
    command: `PG_SCHEMA=${schema} ORBITAL_WATCH_TEST_DB_FAILURE=0 pnpm dev --port ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      PG_SCHEMA: schema,
      ORBITAL_WATCH_TEST_DB_FAILURE: "0",
    },
  },
});
