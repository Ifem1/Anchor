import { expect, test } from "@playwright/test";

test("desktop exposes the evidence-bound journey", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /(Keep the reason|Still a reason)/ })).toBeVisible();
  await page.getByRole("button", { name: /Open sample investigation/ }).click();
  await expect(page.getByRole("heading", { name: "From thesis breach to evidence-bound review" })).toBeVisible();
  await expect(page.getByText("Replay data is not a mainnet observation")).toBeVisible();
});

test("public wallet exploration renders read-only balances without signing in", async ({ page, baseURL }) => {
  const address = "11111111111111111111111111111111";
  const mint = "So11111111111111111111111111111111111111112";
  const observedAt = "2026-12-11T09:00:00Z";
  const origin = new URL(baseURL!).origin;
  // CI may not be able to reach the upstream providers. Exercise the UI and
  // request itself with a deterministic response; check live providers after deploy.
  await page.route("**/v1/wallet/" + address, async (route) => {
    const headers = {
      "access-control-allow-origin": origin,
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "content-type",
      "access-control-allow-methods": "GET,OPTIONS",
    };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    expect(route.request().method()).toBe("GET");
    return route.fulfill({ headers, json: {
      address, slot: 123456, observedAt, tokens: [
        { mint, tokenAccount: "fixture", rawAmount: "1000000000", decimals: 9, uiAmount: 1 },
      ],
      market: [{ mint, token: { name: "Fixture token", symbol: "WSOL", priceUsd: 100 }, pools: [] }],
    } });
  });
  await page.goto("/");
  await page.getByLabel("Solana public address").fill(address);
  await page.getByRole("button", { name: "Explore address" }).click();
  await expect(page.getByRole("heading", { name: "Exposure in focus" })).toBeVisible();
  await expect(page.getByText("Fixture token", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "connect wallet" })).toBeVisible();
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
