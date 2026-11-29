import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

async function expectNoDataError(page: Page): Promise<void> {
  await expect(page.getByTestId("data-error")).toHaveCount(0);
}

test("dashboard renders database-backed figures and the globe", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Monitoring Earth's orbital environment" })).toBeVisible();
  await expect(page.getByText("CATALOGUE ONLINE")).toBeVisible();
  await expect(page.getByText("Catalogued objects at estimated positions")).toBeVisible();
  await expect(page.getByRole("button", { name: /RECOMPUTE NOW/ })).toBeVisible();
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
});
