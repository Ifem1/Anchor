import { describe, expect, it } from "vitest";

const live = process.env.ANCHOR_DEPLOYED_INTEGRATION === "1";
const api = process.env.ANCHOR_API_URL || "https://anchor-api.anchor-lifecycle.workers.dev";
const wrappedSol = "So11111111111111111111111111111111111111112";
const systemAddress = "11111111111111111111111111111111";
const fixtureSignature = "5RXfBFEJcSKQSGqksx9rWfs2YebL8tn2NoMJyTAVh5HrYM7xG6BtLfRbBM7jD9YVQw3UxxUUF3HCTM6Ngosc7m7M";

describe("deployed Worker contract gate", () => {
  it.skipIf(!live)("serves health and live provider-backed read-only routes", async () => {
    const health = await fetch(api + "/v1/health");
    expect(health.status).toBe(200);
    const healthJson = await health.json() as { configured: Record<string, boolean>; readOnly: boolean; quoteOnly: boolean; automatedTrading: boolean };
    expect(Object.values(healthJson.configured).every(Boolean)).toBe(true);
    expect(healthJson.readOnly).toBe(true);
    expect(healthJson.quoteOnly).toBe(true);
    expect(healthJson.automatedTrading).toBe(false);

    const preflight = await fetch(api + "/v1/positions/example", { method: "OPTIONS", headers: { origin: "https://anchor-solana-agent.vercel.app", "access-control-request-method": "DELETE" } });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-methods") || "").toContain("DELETE");
    const internal = await fetch(api + "/internal/monitor", { method: "POST" });
    expect(internal.status).toBe(401);

    const market = await fetch(api + "/v1/market/" + wrappedSol);
    expect(market.status).toBe(200);
    const marketJson = await market.json() as { attribution: string; pools: unknown[] };
    expect(marketJson.attribution).toContain("CoinGecko");
    expect(marketJson.pools.length).toBeGreaterThan(0);

    const quote = await fetch(api + "/v1/quotes/estimate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mint: wrappedSol, amountRaw: "1000000" }) });
    expect(quote.status).toBe(200);
    const quoteJson = await quote.json() as { quote: { status: string; message: string } };
    expect(["quoted", "no-route"]).toContain(quoteJson.quote.status);
    expect(quoteJson.quote.message || "").toContain(quoteJson.quote.status === "quoted" ? "Quote-only" : "No supported route");

    const wallet = await fetch(api + "/v1/wallet/" + systemAddress);
    expect(wallet.status).toBe(200);
    const walletJson = await wallet.json() as { coverage: { aggregatedByMint: boolean; tokenPrograms: string[] } };
    expect(walletJson.coverage.aggregatedByMint).toBe(true);
    expect(walletJson.coverage.tokenPrograms.length).toBe(2);

    const transaction = await fetch(api + "/v1/transactions/" + fixtureSignature + "?owner=" + systemAddress);
    expect(transaction.status).toBe(200);
    const transactionJson = await transaction.json() as { status: string; walletScope: string };
    expect(["confirmed", "failed", "not-found"]).toContain(transactionJson.status);
    expect(transactionJson.walletScope).toContain("wallet");
  });
});
