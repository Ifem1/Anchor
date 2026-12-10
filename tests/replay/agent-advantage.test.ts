import { describe, expect, it } from "vitest";
import { deterministicReport } from "@anchor/agent";
import { evaluateRule } from "@anchor/engine";
import type { Observation, Rule } from "@anchor/schemas";

const rule: Rule = {
  network: "mainnet-beta",
  mint: "ReplayMint111111111111111111111111111111111111",
  metric: "selected_pool_liquidity_usd",
  poolIds: ["replay-pool"],
  lookbackHours: 24,
  operator: "percent_change_below",
  thresholdPercent: -25,
  source: "coingecko_onchain_pool_snapshots",
  maxObservationAgeMinutes: 90,
  missingData: "UNKNOWN",
};

const sample = (id: string, value: number | null, at = "2026-12-09T12:00:00.000Z"): Observation => ({
  id, source: "replay", metric: rule.metric, mint: rule.mint, poolId: "replay-pool", value, unit: "USD", observedAt: at, receivedAt: at, provenance: "deterministic replay", status: "replay",
});

describe("labeled replay: why Anchor beats a plain threshold alert", () => {
  it("connects deterioration to observation ids and uncertainty", () => {
    const current = sample("obs_current", 720);
    const baseline = sample("obs_baseline", 1000);
    const state = evaluateRule(rule, current, baseline, Date.parse("2026-12-09T12:30:00.000Z")).state;
    const report = deterministicReport("incident-1", rule, state, [baseline, current], ["A replay cannot prove why liquidity changed."]);
    expect(state).toBe("BREACHED");
    expect(report.observations).toEqual(["obs_baseline", "obs_current"]);
    expect(report.uncertainty[0]).toContain("cannot prove why");
  });

  it("keeps a price-down but thesis-intact case as MET", () => {
    const current = sample("obs_current", 1050);
    const baseline = sample("obs_baseline", 1000);
    expect(evaluateRule(rule, current, baseline, Date.parse("2026-12-09T12:30:00.000Z")).state).toBe("MET");
  });

  it("keeps missing evidence UNKNOWN", () => {
    expect(evaluateRule(rule, sample("obs_current", null), sample("obs_baseline", 1000), Date.parse("2026-12-09T12:30:00.000Z")).state).toBe("UNKNOWN");
  });
});
