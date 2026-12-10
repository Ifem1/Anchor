import { describe, expect, it } from "vitest";
import { evaluateRule, validateReport } from "@anchor/engine";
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
});
