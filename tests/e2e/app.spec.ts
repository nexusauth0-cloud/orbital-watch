import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

async function expectNoDataError(page: Page): Promise<void> {
  await expect(page.getByTestId("data-error")).toHaveCount(0);
}

test("dashboard renders database-backed figures and the globe", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Monitoring Earth's orbital environment" })).toBeVisible();
  await expect(page.getByText("CATALOGUE ONLINE")).toBeVisible();
  await expect(page.getByText("Catalogued objects at estimated positions")).toBeVisible();
  // The first dev compile of /api/positions can outlast the default assertion.
  await expect(page.getByRole("button", { name: /RECOMPUTE NOW/ })).toBeVisible({ timeout: 30_000 });
  await expectNoDataError(page);
});

test("stats API reports real fixture values", async ({ request }: { request: APIRequestContext }) => {
  const response = await request.get("/api/stats");
  expect(response.status()).toBe(200);
  const payload = await response.json();
  expect(payload.hasSnapshot).toBe(true);
  expect(payload.stats.totalObjects).toBe(4);
  expect(payload.stats.cataloguedDebris).toBe(1);
  expect(payload.providers.length).toBeGreaterThan(0);
});

test("tracker selects an object from the database-backed list", async ({ page }) => {
  await page.goto("/tracker");
  await expect(page.getByRole("heading", { name: "Orbital position visualization" })).toBeVisible();
  await page.getByPlaceholder("Search name or NORAD ID").fill("60001");
  await page.getByRole("button", { name: /E2E ALPHA/ }).click();
  await expect(page.getByText("NORAD 60001")).toBeVisible();
  await expectNoDataError(page);
});

test("catalogue search, type filter and object detail work", async ({ page }) => {
  await page.goto("/catalogue");
  await expect(page.getByText("4 MATCHES")).toBeVisible();

  await page.getByPlaceholder("Name, NORAD ID or international designator").fill("60001");
  await expect(page.getByRole("link", { name: "E2E ALPHA" })).toBeVisible();
  await expect(page.getByRole("link", { name: "E2E BRAVO" })).toHaveCount(0);
  await page.getByRole("link", { name: "E2E ALPHA" }).click();
  await expect(page).toHaveURL(/\/catalogue\/60001$/);
  await expect(page.getByRole("heading", { name: "E2E ALPHA" })).toBeVisible();
  await expect(page.getByText("MEAN MOTION (REV/DAY)")).toBeVisible();

  await page.goto("/catalogue");
  await page.locator("select").first().selectOption("DEBRIS");
  await expect(page.getByRole("link", { name: "E2E DEBRIS" })).toBeVisible();
  await expect(page.getByRole("link", { name: "E2E ALPHA" })).toHaveCount(0);
});

test("analytics and conjunction pages use PostgreSQL data", async ({ page }) => {
  await page.goto("/analytics");
  await expect(page.getByRole("heading", { name: "Orbital population analysis" })).toBeVisible();
  await expect(page.getByText("4 OBJECTS")).toBeVisible();
  await expectNoDataError(page);

  await page.goto("/conjunctions");
  await expect(page.getByRole("heading", { name: "Preliminary proximity screening" })).toBeVisible();
  await expect(page.getByText(/OBJECTS SCREENED/)).toBeVisible({ timeout: 20_000 });
});

test("synchronization rejects unauthenticated callers", async ({ request }: { request: APIRequestContext }) => {
  const missing = await request.post("/api/sync");
  expect(missing.status()).toBe(401);

  const invalid = await request.post("/api/sync", {
    headers: { "x-orbital-watch-sync-key": "not-the-secret" },
  });
  expect(invalid.status()).toBe(401);

  // Vercel Cron invokes the same path with GET and must also be authenticated.
  const cron = await request.get("/api/sync");
  expect(cron.status()).toBe(401);
});

test("health API reports catalogue age and provider completeness", async ({ request }: { request: APIRequestContext }) => {
  const response = await request.get("/api/health");
  expect(response.status()).toBe(200);
  const payload = await response.json();
  expect(payload.database).toBe("reachable");
  expect(payload.schema).toBe("orbital_watch_e2e");
  expect(payload.status).toBe("ok");
  expect(payload.catalogue.size).toBe(4);
  expect(payload.catalogue.stale).toBe(false);
  expect(payload.providers.total).toBe(3);
  expect(payload.providers.covered).toBe(1);
  expect(payload.lastRun.completeness.groupsSuccessful).toBe(2);
  expect(payload.lastRun.completeness.finalCatalogueSize).toBe(4);
});

test("catalogue and detail APIs validate input and return fixture records", async ({ request }: { request: APIRequestContext }) => {
  const page = await request.get("/api/catalog?limit=2&page=2&sort=noradId");
  expect(page.status()).toBe(200);
  const pageBody = await page.json();
  expect(pageBody.total).toBe(4);
  expect(pageBody.items).toHaveLength(2);
  expect(pageBody.items[0].noradId).toBe(60003);

  const invalid = await request.get("/api/catalog?limit=10000");
  expect(invalid.status()).toBe(400);

  const detail = await request.get("/api/catalog/60001");
  expect(detail.status()).toBe(200);
  const detailBody = await detail.json();
  expect(detailBody.object.name).toBe("E2E ALPHA");
  expect(detailBody.syncedAt).toBeTruthy();

  const missing = await request.get("/api/catalog/999999");
  expect(missing.status()).toBe(404);
  const invalidId = await request.get("/api/catalog/not-a-number");
  expect(invalidId.status()).toBe(400);
});

test("positions API propagates known objects and reports unknown IDs", async ({ request }: { request: APIRequestContext }) => {
  const response = await request.post("/api/positions", {
    data: { ids: [60001, 999999] },
  });
  expect(response.status()).toBe(200);
  const payload = await response.json();
  expect(payload.computed).toBe(1);
  expect(payload.positions[0].noradId).toBe(60001);
  expect(payload.errors).toEqual([{ noradId: 999999, reason: "Not in catalogue" }]);

  const invalid = await request.post("/api/positions", { data: { ids: [] } });
  expect(invalid.status()).toBe(400);
});

test("events and settings expose synchronization provenance", async ({ page }) => {
  await page.goto("/events");
  await expect(page.getByRole("heading", { name: "Catalogue events" })).toBeVisible();
  await expect(page.getByText("E2E UNKNOWN")).toBeVisible();
  await expect(page.getByText("Fixture change event")).toBeVisible();
  await expectNoDataError(page);

  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Data sources and methodology" })).toBeVisible();
  await expect(page.getByText("SYNC COMPLETENESS")).toBeVisible();
  await expect(page.getByRole("cell", { name: "CelesTrak GP · active", exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "CelesTrak GP · stations", exact: true })).toBeVisible();
  await expect(page.getByText("covered", { exact: true })).toBeVisible();
  await expectNoDataError(page);
});

test("unknown catalogue detail renders a not-found state", async ({ page }) => {
  const response = await page.goto("/catalogue/999999");
  expect(response?.status()).toBe(404);
  await expect(page.getByText(/not found|could not be found|no object/i).first()).toBeVisible();
});
