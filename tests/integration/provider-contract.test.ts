import { describe, expect, it } from "vitest";

const live = process.env.ANCHOR_LIVE_INTEGRATION === "1";

describe("provider contract gate", () => {
  it("records the live opt-in boundary", () => {
    expect(typeof live).toBe("boolean");
  });

  it.skipIf(!live)("can be enabled for the four configured live providers", async () => {
    const keys = ["COINGECKO_PRO_API_KEY", "HELIUS_API_KEY", "JUPITER_API_KEY", "OPENAI_API_KEY"];
    for (const key of keys) expect(process.env[key]).toBeTruthy();
  });
});
