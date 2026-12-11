import { expect, test } from "@playwright/test";

test("fresh production build exposes the judge replay without an API", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /(Keep the reason|Still a reason)/ })).toBeVisible();
  await expect(page.getByText("COINGECKO × SOLANA / DECISION INTELLIGENCE")).toBeVisible();
  await expect(page.getByText("Market data by CoinGecko").first()).toBeVisible();
  await expect(page.getByText("No funded wallet. No waiting.")).toBeVisible();
  await page.getByRole("button", { name: /Open sample investigation/ }).click();
  await expect(page.getByRole("heading", { name: "From thesis breach to evidence-bound review" })).toBeVisible();
  await expect(page.getByText("Six labeled cases show where a generic alert stops and Anchor continues.")).toBeVisible();
});

test.describe("approved appearance and working controls", () => {
  test.beforeEach(async ({ baseURL }) => {
    test.skip(!["127.0.0.1", "localhost"].includes(new URL(baseURL ?? "https://example.invalid").hostname) && !process.env.ANCHOR_REQUIRE_REDESIGN, "Run against the redesigned build, not the existing production smoke target.");
  });

  test("switches Light, Dark and System, restores the theme and opens the labeled replay", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Still a reason to hold?" })).toBeVisible();
    const quick = page.getByRole("group", { name: "Quick appearance" });
    await expect(quick.getByRole("button", { name: "System" })).toHaveAttribute("aria-pressed", "true");
    const bg = () => page.locator("body").evaluate((body) => getComputedStyle(body).backgroundColor);
    const dark = await bg();
    await quick.getByRole("button", { name: "Light" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    const light = await bg();
    expect(light).not.toBe(dark);
    await page.reload();
    await expect(quick.getByRole("button", { name: "Light" })).toHaveAttribute("aria-pressed", "true");

    await page.getByRole("button", { name: "Play sample investigation" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/Replay data is not a mainnet observation/)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
    await expect(page.getByRole("button", { name: "Play sample investigation" })).toBeFocused();
    await page.getByRole("button", { name: "Play sample investigation" }).click();
    await dialog.getByRole("button", { name: "Review the evidence model" }).click();
    await expect(page).toHaveURL(/\/investigations$/);
    await expect(page.getByRole("heading", { name: "Investigations", exact: true, level: 1 })).toBeInViewport();
    await expect(page.getByRole("heading", { name: "Still a reason to hold?" })).toHaveCount(0);

    const nav = page.getByRole("navigation", { name: "Primary navigation" });
    for (const label of ["Positions", "Timeline", "Settings"]) {
      await nav.getByRole("link", { name: label }).click();
      await expect(page).toHaveURL(new RegExp("/" + label.toLowerCase() + "$"));
      await expect(page.getByRole("heading", { name: label, exact: true, level: 1 })).toBeInViewport();
      await expect(nav.getByRole("link", { name: label })).toHaveAttribute("aria-current", "page");
    }
    const appearance = page.getByRole("group", { name: "Appearance options" });
    await appearance.getByRole("button", { name: "Dark" }).click();
    await expect(quick.getByRole("button", { name: "Dark" })).toHaveAttribute("aria-pressed", "true");
    expect(await bg()).toBe(dark);
    await appearance.getByRole("button", { name: "System" }).click();
    await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    expect(await bg()).toBe(light);
    await nav.getByRole("link", { name: "Today" }).click();
    await expect(page.getByRole("heading", { name: "Still a reason to hold?" })).toBeVisible();
    await expect(page.locator(".preview-device")).toHaveCSS("animation-name", "none");
    expect(errors).toEqual([]);
  });

  test("on mobile, both themes preserve public wallet, market, quote and audit requests", async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const calls: string[] = [];
    const headers = { "access-control-allow-origin": new URL(baseURL!).origin, "access-control-allow-credentials": "true", "access-control-allow-headers": "content-type", "access-control-allow-methods": "GET,POST,OPTIONS" };
    const address = "11111111111111111111111111111111";
    const mint = "So11111111111111111111111111111111111111112";
    const observedAt = "2026-12-11T09:00:00.000Z";
    const market = { mint, token: { symbol: "WSOL", name: "Fixture token", priceUsd: 123 }, pools: [], observedAt };
    await page.route("**/v1/**", async (route) => {
      const req = route.request();
      const p = new URL(req.url()).pathname;
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      calls.push(p);
      const json = p.includes("/wallet/") ? {
        address, slot: 999, observedAt, market: [market],
        tokens: [{ mint, rawAmount: "1000000000", decimals: 9, uiAmount: 1, tokenAccount: "test-fixture" }],
      } : p.includes("/market/") ? market : p.includes("/quotes/") ? {
        quote: { status: "no-route", inputAmountRaw: "250000000", outputAmountRaw: null, walletAddress: address, receivedAt: observedAt,
          expiresAt: new Date(Date.now() + 60_000).toISOString(), router: null, message: "No route in fixture" },
      } : p.includes("/transactions/") ? {
        status: "observed", classification: "Fixture audit", walletScope: "Read-only", feeLamports: 5000, fairness: "unknown",
      } : p.endsWith("/health") ? { readOnly: true } : { authenticated: false, address: null };
      return route.fulfill({ headers, json });
    });
    await page.goto("/");
    const quick = page.getByRole("group", { name: "Quick appearance" });
    const mobile = page.getByRole("navigation", { name: "Mobile navigation" });
    await expect(mobile.getByRole("link", { name: "Settings" })).toBeVisible();
    await quick.getByRole("button", { name: "Dark" }).click();
    await page.getByLabel("Solana public address").fill(address);
    await page.getByRole("button", { name: "Explore address" }).click();
    await expect(page).toHaveURL(/\/positions$/);
    await expect(page.getByRole("heading", { name: "Exposure in focus" })).toBeVisible();
    await page.getByRole("button", { name: "Open market evidence" }).click();
    await expect(page.getByRole("heading", { name: /Fixture token/ })).toBeVisible();
    await page.getByRole("button", { name: /check quote/i }).first().click();
    await expect.poll(() => calls.includes("/v1/quotes/estimate")).toBe(true);
    await quick.getByRole("button", { name: "Light" }).click();
    await mobile.getByRole("link", { name: "Timeline" }).click();
    await page.getByRole("link", { name: "Audit a signature" }).click();
    await page.getByLabel("Solana transaction signature").fill("fixture-signature");
    await page.getByRole("button", { name: "Audit signature" }).click();
    await expect(page.getByText("Fixture audit", { exact: true })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/timeline$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/positions$/);
    await expect(page.getByRole("heading", { name: "Exposure in focus" })).toBeVisible();
    await expect(page.getByLabel("Solana public address")).toHaveValue(address);
    expect(calls.filter((path) => path.includes("/v1/wallet/"))).toHaveLength(1);
    expect(calls).toEqual(expect.arrayContaining(["/v1/wallet/" + address, "/v1/market/" + mint, "/v1/transactions/fixture-signature"]));
    expect(await page.locator("html").evaluate((doc) => doc.scrollWidth)).toBeLessThanOrEqual(390);
  });
});

test("direct page links work and a private position stays selected across pages", async ({ page, baseURL }) => {
  test.skip(!process.env.ANCHOR_E2E_BASE_URL, "Verifies the locally built routes, not the default live URL.");
  const address = "11111111111111111111111111111111";
  const id = "test-position";
  const position = { id, wallet_address: address, mint: "So11111111111111111111111111111111111111112",
    label: "Fixture watch", status: "active" };
  const requests: string[] = [];
  await page.route("**/v1/**", async (route) => {
    const headers = { "access-control-allow-origin": new URL(baseURL!).origin, "access-control-allow-credentials": "true",
      "access-control-allow-headers": "content-type", "access-control-allow-methods": "GET,OPTIONS" };
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const path = new URL(req.url()).pathname;
    requests.push(path);
    const json = path.endsWith("/auth/session") ? { authenticated: true, address }
      : path.endsWith("/positions") ? { positions: [position] }
      : path.endsWith("/positions/" + id) ? { position, thesis: [], rules: [], evaluations: [],
        timeline: [{ id: "event-1", event_type: "position_saved", occurred_at: "2026-12-11T08:00:00Z",
          summary: "Fixture position was saved", evidenceIds: [], payload: {} }] }
      : path.endsWith("/incidents") ? { incidents: [], notifications: [], unreadCount: 0 } : { readOnly: true };
    return route.fulfill({ headers, json });
  });

  const start = await page.goto("/positions");
  expect(start?.status()).toBe(200);
  await expect(page).toHaveTitle("Positions | Anchor");
  await page.getByRole("button", { name: /Fixture watch/ }).click();
  await expect(page.getByRole("heading", { name: "Fixture watch" })).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Primary navigation" });
  await nav.getByRole("link", { name: "Timeline" }).click();
  await expect(page.getByText("Fixture position was saved")).toBeVisible();
  await expect(page.getByRole("button", { name: /disconnect/i })).toBeVisible();
  await nav.getByRole("link", { name: "Investigations" }).click();
  await expect(page.getByText("No incidents yet.", { exact: false })).toBeVisible();
  await nav.getByRole("link", { name: "Positions" }).click();
  await expect(page.getByRole("heading", { name: "Fixture watch" })).toBeVisible();
  expect(requests.filter((path) => path.endsWith("/auth/session"))).toHaveLength(1);
  expect(requests.filter((path) => path.endsWith("/positions/" + id))).toHaveLength(1);

  const direct = await page.goto("/settings");
  expect(direct?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Positions", level: 1 })).toHaveCount(0);
  await page.goto("/#transaction-audit");
  await expect(page).toHaveURL(new RegExp("/timeline#transaction-audit$"));
  await expect(page.getByRole("heading", { name: "Audit a swap signature." })).toBeVisible();
});
