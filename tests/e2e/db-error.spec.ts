import { expect, test } from "@playwright/test";

test("database outages produce useful page and API error states", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.getByTestId("data-error")).toBeVisible();
  await expect(page.getByText("DATA UNAVAILABLE")).toBeVisible();

  const catalogue = await request.get("/api/catalog");
  expect(catalogue.status()).toBe(503);
  expect((await catalogue.json()).error).toBe("Database unavailable");

  const stats = await request.get("/api/stats");
  expect(stats.status()).toBe(503);
});
