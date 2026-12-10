import { expect, test } from "@playwright/test";

test("fresh production build exposes the judge replay without an API", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Keep the reason/ })).toBeVisible();
  await expect(page.getByText("COINGECKO × SOLANA / DECISION INTELLIGENCE")).toBeVisible();
  await expect(page.getByText("Market data by CoinGecko").first()).toBeVisible();
  await expect(page.getByText("No funded wallet. No waiting.")).toBeVisible();
  await page.getByRole("button", { name: /Open sample investigation/ }).click();
  await expect(page.getByRole("heading", { name: "From thesis breach to evidence-bound review" })).toBeVisible();
  await expect(page.getByText("Six labeled cases show where a generic alert stops and Anchor continues.")).toBeVisible();
});
