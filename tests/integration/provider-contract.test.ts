import { describe, expect, it } from "vitest";

const live = process.env.ANCHOR_LIVE_INTEGRATION === "1";
const coingecko = "https://pro-api.coingecko.com/api/v3";
const helius = "https://mainnet.helius-rpc.com/?api-key=" + (process.env.HELIUS_API_KEY || "");
const jupiter = "https://api.jup.ag/swap/v2/order?inputMint=So11111111111111111111111111111111111111112&outputMint=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v&amount=1000000";

describe("provider contract gate", () => {
  it("records the live opt-in boundary", () => {
    expect(typeof live).toBe("boolean");
  });

  it.skipIf(!live)("executes real contract checks against every configured provider", async () => {
    expect(process.env.COINGECKO_PRO_API_KEY).toBeTruthy();
    expect(process.env.HELIUS_API_KEY).toBeTruthy();
    expect(process.env.JUPITER_API_KEY).toBeTruthy();
    expect(process.env.OPENAI_API_KEY).toBeTruthy();

    const cgResponse = await fetch(coingecko + "/onchain/networks/solana/tokens/So11111111111111111111111111111111111111112", { headers: { "x-cg-pro-api-key": process.env.COINGECKO_PRO_API_KEY!, accept: "application/json" } });
    expect(cgResponse.status).toBe(200);
    const cg = await cgResponse.json() as { data?: { id?: string; attributes?: Record<string, unknown> } };
    expect(cg.data?.id).toBeTruthy();
    expect(cg.data?.attributes).toBeTruthy();

    const heliusResponse = await fetch(helius, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getVersion", params: [] }) });
    expect(heliusResponse.status).toBe(200);
    const heliusJson = await heliusResponse.json() as { result?: { "solana-core"?: string } };
    expect(heliusJson.result?.["solana-core"]).toBeTruthy();

    const jupiterResponse = await fetch(jupiter, { headers: { "x-api-key": process.env.JUPITER_API_KEY!, accept: "application/json" } });
    expect(jupiterResponse.status).toBe(200);
    const jupiterJson = await jupiterResponse.json() as { inAmount?: string; outAmount?: string; routePlan?: unknown[] };
    expect(jupiterJson.inAmount).toBe("1000000");
    expect(typeof jupiterJson.outAmount === "string" || Array.isArray(jupiterJson.routePlan)).toBe(true);

    const openAiResponse = await fetch("https://api.openai.com/v1/chat/completions", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + process.env.OPENAI_API_KEY }, body: JSON.stringify({ model: "gpt-4o-mini", temperature: 0, max_tokens: 16, response_format: { type: "json_object" }, messages: [{ role: "system", content: "Return JSON only." }, { role: "user", content: "Return {\"contract\":\"ok\"}." }] }) });
    expect(openAiResponse.status).toBe(200);
    const openAiJson = await openAiResponse.json() as { choices?: Array<{ message?: { content?: string } }> };
    expect(openAiJson.choices?.[0]?.message?.content).toContain("contract");
  }, 30_000);
});
