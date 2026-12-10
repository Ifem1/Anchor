import { describe, expect, it } from "vitest";
import { evaluateRule, incidentKey, percentChange, plainRule, selectBaseline, validateReport } from "@anchor/engine";
import type { Observation, Rule } from "@anchor/schemas";

const rule: Rule = {
  network: "mainnet-beta",
  mint: "Mint1111111111111111111111111111111111111111",
  metric: "selected_pool_liquidity_usd",
  poolIds: ["pool-1"],
  lookbackHours: 24,
  operator: "percent_change_below",
  thresholdPercent: -25,
  source: "coingecko_onchain_pool_snapshots",
  maxObservationAgeMinutes: 90,
  missingData: "UNKNOWN",
};

function observation(id: string, value: number | null, receivedAt = "2026-12-09T12:00:00.000Z"): Observation {
  return { id, source: "coingecko", metric: rule.metric, mint: rule.mint, poolId: "pool-1", value, unit: "USD", observedAt: receivedAt, receivedAt, provenance: "fixture", status: value === null ? "unavailable" : "replay" };
}

describe("Anchor deterministic rule engine", () => {
  it("uses decimal-safe percentage semantics", () => {
    expect(percentChange(75, 100)).toBe(-25);
    expect(percentChange(0, 0)).toBeNull();
  });

  it("marks a deterioration as breached", () => {
    const result = evaluateRule(rule, observation("current", 70, "2026-12-09T12:00:00.000Z"), observation("baseline", 100, "2026-12-08T12:00:00.000Z"), Date.parse("2026-12-09T12:30:00.000Z"));
    expect(result.state).toBe("BREACHED");
    expect(result.changePct).toBe(-30);
  });

  it("does not turn missing data into a pass", () => {
    const result = evaluateRule(rule, observation("current", null, "2026-12-09T12:00:00.000Z"), observation("baseline", 100, "2026-12-08T12:00:00.000Z"), Date.parse("2026-12-09T12:30:00.000Z"));
    expect(result.state).toBe("UNKNOWN");
  });

  it("rejects stale or mismatched evidence", () => {
    expect(evaluateRule(rule, observation("current", 70, "2026-12-09T12:00:00.000Z"), observation("baseline", 100, "2026-12-07T00:00:00.000Z"), Date.parse("2026-12-09T12:30:00.000Z")).state).toBe("UNKNOWN");
    expect(evaluateRule(rule, { ...observation("current", 70), mint: "OtherMint111111111111111111111111111111111111" }, observation("baseline", 100, "2026-12-08T12:00:00.000Z"), Date.parse("2026-12-09T12:30:00.000Z")).state).toBe("UNKNOWN");
  });

  it("selects the closest historical baseline at the approved lookback", () => {
    const current = observation("current", 70, "2026-12-09T12:00:00.000Z");
    const exact = observation("exact", 100, "2026-12-08T12:00:00.000Z");
    const newer = observation("newer", 90, "2026-12-09T11:30:00.000Z");
    expect(selectBaseline(rule, current, [newer, exact], Date.parse("2026-12-09T12:30:00.000Z"))?.id).toBe("exact");
  });

  it("selects a 168 hour baseline without a fixed candidate-count cutoff", () => {
    const longRule = { ...rule, lookbackHours: 168, baselineToleranceMinutes: 60 };
    const current = observation("long-current", 70, "2026-12-10T12:00:00.000Z");
    const candidates = Array.from({ length: 220 }, (_, index) => observation("noise-" + index, 10 + index, new Date(Date.parse(current.observedAt) - (index + 1) * 30 * 60_000).toISOString()));
    const exact = observation("long-exact", 100, "2026-12-03T12:00:00.000Z");
    expect(selectBaseline(longRule, current, [...candidates, exact])?.id).toBe("long-exact");
  });

  it("deduplicates by position, rule version and interval", () => {
    expect(incidentKey("p1", "r1", "window")).toBe("p1:r1:window");
  });

  it("renders an explicit rule", () => {
    expect(plainRule(rule)).toContain("selected pool liquidity usd");
    expect(plainRule(rule)).toContain("UNKNOWN");
  });

  it("rejects an unsourced numeric claim", () => {
    expect(() => validateReport({
      incidentId: "i1",
      ruleState: "BREACHED",
      finding: "supported",
      observations: ["missing"],
      claims: [{ kind: "measurement", observationIds: ["missing"], text: "Liquidity fell 28%." }],
      impactScope: "unknown",
      uncertainty: [],
      suggestedReviewStep: "review",
      followUpAt: null,
    }, new Map())).toThrow();
  });
});
