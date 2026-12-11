import { expect, test } from "@playwright/test";

test("desktop exposes the evidence-bound journey", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /(Keep the reason|Still a reason)/ })).toBeVisible();
  await page.getByRole("button", { name: /Open sample investigation/ }).click();
  await expect(page.getByRole("heading", { name: "From thesis breach to evidence-bound review" })).toBeVisible();
  await expect(page.getByText("Replay data is not a mainnet observation")).toBeVisible();
});

test("public wallet exploration stays live and read-only", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Solana public address").fill("11111111111111111111111111111111");
  await page.getByRole("button", { name: "Explore address" }).click();
  await expect(page.getByText("LIVE MAINNET OBSERVATION", { exact: true })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByText("CoinGecko").first()).toBeVisible();
  await expect(page.getByText("Jupiter quote-only").first()).toBeVisible();
});

test.describe("mobile", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test("keeps the primary journey usable", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("navigation", { name: "Mobile navigation" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Explore address" })).toBeVisible();
  });
});
