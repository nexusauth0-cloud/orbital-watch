import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.E2E_DB_ERROR_PORT ?? 3101);
const schema = process.env.E2E_PG_SCHEMA ?? "orbital_watch_e2e";

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/db-error.spec.ts",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://localhost:${port}`,
  },
  webServer: {
    command: `PG_SCHEMA=${schema} ORBITAL_WATCH_TEST_DB_FAILURE=1 pnpm dev --port ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      PG_SCHEMA: schema,
      ORBITAL_WATCH_TEST_DB_FAILURE: "1",
    },
  },
});
