import { describe, expect, it } from "vitest";
import { classifyLiquidityMovement, evaluateRule, validateReport } from "@anchor/engine";
import type { Observation, Rule } from "@anchor/schemas";

const rule: Rule = { network: "mainnet-beta", mint: "Mint1111111111111111111111111111111111111111", metric: "selected_pool_liquidity_usd", poolIds: ["verified-pool"], lookbackHours: 24, baselineToleranceMinutes: 60, operator: "percent_change_below", thresholdPercent: -25, source: "coingecko_onchain_pool_snapshots", maxObservationAgeMinutes: 90, missingData: "UNKNOWN" };
const obs = (id: string, value: number | null, at: string, poolId = "verified-pool"): Observation => ({ id, source: "coingecko", metric: rule.metric, mint: rule.mint, poolId, value, unit: "USD", observedAt: at, receivedAt: "2026-12-10T12:00:00.000Z", provenance: "test", status: value === null ? "unavailable" : "live" });

describe("adversarial evidence validation", () => {
  it("rejects a pool mismatch even when the numeric change would breach", () => {
    const current = obs("current", 500, "2026-12-10T12:00:00.000Z", "attacker-pool");
    const baseline = obs("baseline", 1000, "2026-12-09T12:00:00.000Z");
    expect(evaluateRule(rule, current, baseline, Date.parse("2026-12-10T12:30:00.000Z")).state).toBe("UNKNOWN");
  });

  it("rejects unsupported numeric context outside cited claims", () => {
    const evidence = new Map([["current", obs("current", 500, "2026-12-10T12:00:00.000Z")]]);
    expect(() => validateReport({ incidentId: "incident", ruleState: "BREACHED", finding: "supported", observations: ["current"], claims: [{ kind: "measurement", observationIds: ["current"], text: "The cited pool measurement is recorded." }], impactScope: "The position has 100 units.", uncertainty: [], suggestedReviewStep: "Review", followUpAt: null }, evidence)).toThrow("Numeric statements");
  });

  it("keeps unavailable observations UNKNOWN", () => {
    expect(evaluateRule(rule, obs("current", null, "2026-12-10T12:00:00.000Z"), obs("baseline", 1000, "2026-12-09T12:00:00.000Z"), Date.parse("2026-12-10T12:30:00.000Z")).state).toBe("UNKNOWN");
  });

  it("rejects a numerically incorrect value or percentage even when evidence is cited", () => {
    const baseline = obs("baseline", 1000, "2026-12-09T12:00:00.000Z");
    const current = obs("current", 700, "2026-12-10T12:00:00.000Z");
    const evidence = new Map([[baseline.id, baseline], [current.id, current]]);
    expect(() => validateReport({
      incidentId: "incident",
      ruleState: "BREACHED",
      finding: "supported",
      observations: [baseline.id, current.id],
      claims: [{ kind: "measurement", observationIds: [baseline.id, current.id], text: "Liquidity changed by -25%.", facts: [{ kind: "percent_change", fromObservationId: baseline.id, toObservationId: current.id, value: -25, unit: "%" }] }],
      impactScope: "The monitored pool only.", uncertainty: [], suggestedReviewStep: "Review", followUpAt: null,
    }, evidence, { incidentId: "incident", expectedState: "BREACHED", rule, current, baseline })).toThrow("Numeric fact");
  });

  it("rejects a mismatched incident or rule state", () => {
    const baseline = obs("baseline", 1000, "2026-12-09T12:00:00.000Z");
    const current = obs("current", 700, "2026-12-10T12:00:00.000Z");
    const evidence = new Map([[baseline.id, baseline], [current.id, current]]);
    const report = { incidentId: "other", ruleState: "MET", finding: "inconclusive", observations: [baseline.id, current.id], claims: [], impactScope: "The monitored pool only.", uncertainty: [], suggestedReviewStep: "Review", followUpAt: null };
    expect(() => validateReport(report, evidence, { incidentId: "incident", expectedState: "BREACHED", rule, current, baseline })).toThrow();
  });

  it("does not infer a withdrawal from incomplete cross-pool coverage", () => {
    const baseline = obs("baseline", 1000, "2026-12-09T12:00:00.000Z");
    const current = { ...obs("current", 500, "2026-12-10T12:00:00.000Z"), context: { pools: [{ id: "verified-pool", liquidityUsd: 500, volume24hUsd: 1, tradeCount24h: 1 }], totalLiquidityUsd: null, coverageStatus: "partial" as const, coveredPoolCount: 1, requestedPoolCount: 2 } };
    const historical = { ...baseline, context: { pools: [{ id: "verified-pool", liquidityUsd: 1000, volume24hUsd: 1, tradeCount24h: 1 }, { id: "other-pool", liquidityUsd: 500, volume24hUsd: 1, tradeCount24h: 1 }], totalLiquidityUsd: 1500, coverageStatus: "complete" as const, coveredPoolCount: 2, requestedPoolCount: 2 } };
    expect(classifyLiquidityMovement(current, historical, "verified-pool")).toBe("unavailable");
    expect(evaluateRule({ ...rule, metric: "cross_pool_liquidity_usd" }, current, historical, Date.parse("2026-12-10T12:30:00.000Z")).state).toBe("UNKNOWN");
  });

  it("rejects artificial deterioration when the complete tracked pool set changed", () => {
    const baseline = { ...obs("baseline", 1500, "2026-12-09T12:00:00.000Z"), context: { pools: [{ id: "verified-pool", liquidityUsd: 1000, volume24hUsd: 1, tradeCount24h: 1 }, { id: "other-pool", liquidityUsd: 500, volume24hUsd: 1, tradeCount24h: 1 }], totalLiquidityUsd: 1500, coverageStatus: "complete" as const, trackedPoolIds: ["verified-pool", "other-pool"] } };
    const current = { ...obs("current", 1000, "2026-12-10T12:00:00.000Z"), context: { pools: [{ id: "verified-pool", liquidityUsd: 1000, volume24hUsd: 1, tradeCount24h: 1 }, { id: "new-pool", liquidityUsd: 0, volume24hUsd: 1, tradeCount24h: 1 }], totalLiquidityUsd: 1000, coverageStatus: "complete" as const, trackedPoolIds: ["verified-pool", "new-pool"] } };
    expect(classifyLiquidityMovement(current, baseline, "verified-pool")).toBe("unavailable");
    expect(evaluateRule({ ...rule, metric: "cross_pool_liquidity_usd" }, current, baseline, Date.parse("2026-12-10T12:30:00.000Z")).state).toBe("UNKNOWN");
  });

  it("labels reserve movement as a candidate rather than proving a withdrawal", () => {
    const baseline = { ...obs("baseline", 1500, "2026-12-09T12:00:00.000Z"), context: { pools: [{ id: "verified-pool", liquidityUsd: 1000, volume24hUsd: 1, tradeCount24h: 1 }, { id: "other-pool", liquidityUsd: 500, volume24hUsd: 1, tradeCount24h: 1 }], totalLiquidityUsd: 1500, coverageStatus: "complete" as const, trackedPoolIds: ["verified-pool", "other-pool"] } };
    const current = { ...obs("current", 500, "2026-12-10T12:00:00.000Z"), context: { pools: [{ id: "verified-pool", liquidityUsd: 500, volume24hUsd: 1, tradeCount24h: 1 }, { id: "other-pool", liquidityUsd: 500, volume24hUsd: 1, tradeCount24h: 1 }], totalLiquidityUsd: 1000, coverageStatus: "complete" as const, trackedPoolIds: ["verified-pool", "other-pool"] } };
    expect(classifyLiquidityMovement(current, baseline, "verified-pool")).toBe("withdrawal_candidate");
  });

  it("rejects unsupported causal language even without a numeric escape hatch", () => {
    const evidence = new Map([["current", obs("current", 500, "2026-12-10T12:00:00.000Z")]]);
    expect(() => validateReport({ incidentId: "incident", ruleState: "BREACHED", finding: "supported", observations: ["current"], claims: [{ kind: "context", observationIds: ["current"], text: "The pool fell because of an owner withdrawal." }], impactScope: "The monitored pool only.", uncertainty: [], suggestedReviewStep: "Review", followUpAt: null }, evidence)).toThrow("unsupported");
  });
});
