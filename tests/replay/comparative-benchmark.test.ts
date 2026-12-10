import { describe, expect, it } from "vitest";
import { classifyLiquidityMovement, evaluateRule } from "@anchor/engine";
import type { Observation, Rule } from "@anchor/schemas";

const mint = "BenchmarkMint111111111111111111111111111111111";
const rule: Rule = { network: "mainnet-beta", mint, metric: "selected_pool_liquidity_usd", poolIds: ["pool-a"], lookbackHours: 24, baselineToleranceMinutes: 60, operator: "percent_change_below", thresholdPercent: -25, source: "coingecko_onchain_pool_snapshots", maxObservationAgeMinutes: 90, missingData: "UNKNOWN" };
const observation = (id: string, value: number | null, metric = rule.metric, at = "2026-12-10T12:00:00.000Z"): Observation => ({ id, source: "replay", metric, mint, poolId: "pool-a", value, unit: metric === "pool_volume_usd" ? "USD" : "USD", observedAt: at, receivedAt: "2026-12-10T12:30:00.000Z", provenance: "labeled comparative benchmark fixture", status: "replay" });

describe("reproducible Anchor comparative benchmark", () => {
  it.each([
    ["thesis breach", -30, "BREACHED"],
    ["intact thesis", 5, "MET"],
  ])("keeps the approved thesis decision stable for %s", (_name, change, expected) => {
    const baseline = observation("baseline", 1000, rule.metric, "2026-12-09T12:00:00.000Z");
    const current = observation("current", 1000 * (1 + change / 100));
    expect(evaluateRule(rule, current, baseline, Date.parse("2026-12-10T12:30:00.000Z")).state).toBe(expected);
  });

  it("separates a migration candidate from proven on-chain movement", () => {
    const context = (selected: number, other: number, total: number) => ({ pools: [{ id: "pool-a", liquidityUsd: selected, volume24hUsd: 1, tradeCount24h: 1 }, { id: "pool-b", liquidityUsd: other, volume24hUsd: 1, tradeCount24h: 1 }], totalLiquidityUsd: total, coverageStatus: "complete" as const, trackedPoolIds: ["pool-a", "pool-b"] });
    const baseline = { ...observation("baseline", 1000, rule.metric, "2026-12-09T12:00:00.000Z"), context: context(1000, 500, 1500) };
    const current = { ...observation("current", 700), context: context(700, 800, 1500) };
    expect(classifyLiquidityMovement(current, baseline, "pool-a")).toBe("migration_candidate");
  });

  it("keeps missing evidence UNKNOWN", () => {
    expect(evaluateRule(rule, observation("current", null), observation("baseline", 1000, rule.metric, "2026-12-09T12:00:00.000Z"), Date.parse("2026-12-10T12:30:00.000Z")).state).toBe("UNKNOWN");
  });

  it("treats exit deterioration as a supporting quote signal, not a thesis breach", () => {
    const quoteBefore = 1_000_000;
    const quoteNow = 700_000;
    expect((quoteNow - quoteBefore) / quoteBefore * 100).toBe(-30);
    expect(evaluateRule(rule, observation("current", 990), observation("baseline", 1000, rule.metric, "2026-12-09T12:00:00.000Z"), Date.parse("2026-12-10T12:30:00.000Z")).state).toBe("MET");
  });

  it("does not replace a conflicting volume signal with an unapproved conclusion", () => {
    const liquidity = evaluateRule(rule, observation("current", 700), observation("baseline", 1000, rule.metric, "2026-12-09T12:00:00.000Z"), Date.parse("2026-12-10T12:30:00.000Z"));
    const volumeRule = { ...rule, metric: "pool_volume_usd" as const, thresholdPercent: -25 };
    const volume = evaluateRule(volumeRule, observation("volume-current", 1300, volumeRule.metric), observation("volume-baseline", 1000, volumeRule.metric, "2026-12-09T12:00:00.000Z"), Date.parse("2026-12-10T12:30:00.000Z"));
    expect(liquidity.state).toBe("BREACHED");
    expect(volume.state).toBe("MET");
  });
});
