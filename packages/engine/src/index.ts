import type { Observation, Report, Rule, RuleProposal } from "@anchor/schemas";
import { ReportSchema, RuleProposalSchema, RuleSchema } from "@anchor/schemas";

export type RuleEvaluation = {
  state: "MET" | "BREACHED" | "UNKNOWN";
  changePct: number | null;
  reason: string;
};

export type ReportValidationContext = {
  incidentId?: string;
  expectedState?: RuleEvaluation["state"] | "PAUSED";
  rule?: Rule;
  current?: Observation | null;
  baseline?: Observation | null;
};

export function selectBaseline(rule: Rule, current: Observation, candidates: Observation[], now = Date.now()): Observation | null {
  const currentObservedAt = Date.parse(current.observedAt);
  if (!Number.isFinite(currentObservedAt)) return null;
  const target = currentObservedAt - rule.lookbackHours * 3_600_000;
  const tolerance = (rule.baselineToleranceMinutes || 120) * 60_000;
  return candidates
    .filter((item) => item.id !== current.id && item.status !== "unavailable")
    .filter((item) => item.mint === rule.mint && item.poolId === rule.poolIds[0] && item.metric === rule.metric)
    .filter((item) => {
      const observedAt = Date.parse(item.observedAt);
      return Number.isFinite(observedAt) && observedAt <= target && Math.abs(target - observedAt) <= tolerance;
    })
    .sort((a, b) => Math.abs(target - Date.parse(a.observedAt)) - Math.abs(target - Date.parse(b.observedAt)))[0] || null;
}

export function percentChange(current: number | null, baseline: number | null): number | null {
  if (current === null || baseline === null || !Number.isFinite(current) || !Number.isFinite(baseline) || baseline === 0) {
    return null;
  }
  return ((current - baseline) / Math.abs(baseline)) * 100;
}

export function evaluateRule(rule: Rule, current: Observation | null, baseline: Observation | null, now = Date.now()): RuleEvaluation {
  if (!current || !baseline) return { state: "UNKNOWN", changePct: null, reason: "A comparable current and baseline observation is required." };
  const currentAge = now - Date.parse(current.receivedAt);
  const maxAge = rule.maxObservationAgeMinutes * 60_000;
  if (!Number.isFinite(currentAge) || currentAge > maxAge || currentAge < -5 * 60_000) {
    return { state: "UNKNOWN", changePct: null, reason: "The current observation is stale or timestamped in the future." };
  }
  const currentObservedAt = Date.parse(current.observedAt);
  const baselineObservedAt = Date.parse(baseline.observedAt);
  const target = currentObservedAt - rule.lookbackHours * 3_600_000;
  if (!Number.isFinite(currentObservedAt) || !Number.isFinite(baselineObservedAt) || baselineObservedAt > target || Math.abs(target - baselineObservedAt) > (rule.baselineToleranceMinutes || 120) * 60_000) {
    return { state: "UNKNOWN", changePct: null, reason: "The baseline is outside the approved lookback window." };
  }
  if (current.metric !== rule.metric || baseline.metric !== rule.metric || current.mint !== rule.mint || baseline.mint !== rule.mint || current.poolId !== rule.poolIds[0] || baseline.poolId !== rule.poolIds[0]) {
    return { state: "UNKNOWN", changePct: null, reason: "Observation identity does not match the approved mint and pool." };
  }
  if ((rule.metric === "cross_pool_liquidity_usd" || rule.metric === "selected_pool_share_pct") &&
      (current.context?.coverageStatus !== "complete" || baseline.context?.coverageStatus !== "complete" || !sameTrackedPoolSet(current, baseline))) {
    return { state: "UNKNOWN", changePct: null, reason: "Cross-pool evidence is incomplete; liquidity movement is unavailable rather than deteriorated." };
  }
  const changePct = percentChange(current.value, baseline.value);
  if (changePct === null) return { state: "UNKNOWN", changePct: null, reason: "The baseline is missing, zero or not comparable." };
  const breached = rule.operator === "percent_change_below" ? changePct <= rule.thresholdPercent : changePct >= rule.thresholdPercent;
  return { state: breached ? "BREACHED" : "MET", changePct, reason: breached ? "The approved boundary was crossed." : "The approved boundary was not crossed." };
}

export type LiquidityMovement = "reserve_deterioration" | "migration_candidate" | "withdrawal_candidate" | "unavailable" | "undetermined";

function trackedPoolIds(observation: Observation): string[] {
  const explicit = observation.context?.trackedPoolIds;
  return [...(explicit && explicit.length ? explicit : observation.context?.pools.map((pool) => pool.id) || [])].sort();
}

export function sameTrackedPoolSet(current: Observation, baseline: Observation): boolean {
  const currentSet = trackedPoolIds(current);
  const baselineSet = trackedPoolIds(baseline);
  return currentSet.length > 0 && currentSet.length === baselineSet.length && currentSet.every((poolId, index) => poolId === baselineSet[index]);
}

/** Classify only the pools actually covered at both observations. Missing coverage is never treated as a zero. */
export function classifyLiquidityMovement(current: Observation | null, baseline: Observation | null, selectedPoolId: string): LiquidityMovement {
  if (!current?.context || !baseline?.context || current.context.coverageStatus !== "complete" || baseline.context.coverageStatus !== "complete" || !sameTrackedPoolSet(current, baseline)) return "unavailable";
  const currentById = new Map(current.context.pools.map((pool) => [pool.id, pool]));
  const baselineById = new Map(baseline.context.pools.map((pool) => [pool.id, pool]));
  if (!currentById.has(selectedPoolId) || !baselineById.has(selectedPoolId)) return "unavailable";
  const selectedCurrent = currentById.get(selectedPoolId)?.liquidityUsd;
  const selectedBaseline = baselineById.get(selectedPoolId)?.liquidityUsd;
  if (selectedCurrent === null || selectedCurrent === undefined || selectedBaseline === null || selectedBaseline === undefined) return "unavailable";
  const selectedDelta = selectedCurrent - selectedBaseline;
  if (selectedDelta >= 0) return "undetermined";
  let otherPoolGain = false;
  for (const [poolId, currentPool] of currentById) {
    if (poolId === selectedPoolId) continue;
    const baselinePool = baselineById.get(poolId);
    if (currentPool.liquidityUsd !== null && currentPool.liquidityUsd !== undefined && baselinePool?.liquidityUsd !== null && baselinePool?.liquidityUsd !== undefined && currentPool.liquidityUsd > baselinePool.liquidityUsd) otherPoolGain = true;
  }
  const currentTotal = current.context.totalLiquidityUsd;
  const baselineTotal = baseline.context.totalLiquidityUsd;
  // CoinGecko reserve snapshots show value changes, not an on-chain withdrawal.
  // Keep candidate classifications explicit so the UI and agent cannot promote
  // a reserve move into a proven user or LP action.
  if (otherPoolGain && currentTotal !== null && baselineTotal !== null && currentTotal >= baselineTotal * 0.9) return "migration_candidate";
  if (currentTotal !== null && baselineTotal !== null && currentTotal < baselineTotal * 0.9) return "withdrawal_candidate";
  return otherPoolGain ? "migration_candidate" : selectedDelta < 0 ? "reserve_deterioration" : "undetermined";
}

export function incidentKey(positionId: string, ruleVersionId: string, windowStart: string): string {
  return [positionId, ruleVersionId, windowStart].join(":");
}

export function plainRule(rule: Rule): string {
  const operator = rule.operator === "percent_change_below" ? "falls below" : "rises above";
  return rule.metric.replaceAll("_", " ") + " for pool " + rule.poolIds[0] + " " + operator + " " + rule.thresholdPercent + "% over " + rule.lookbackHours + "h. Missing data stays UNKNOWN.";
}

export function validateProposal(input: unknown): RuleProposal {
  return RuleProposalSchema.parse(input);
}

export function validateReport(input: unknown, observations: Map<string, Observation>, context: ReportValidationContext = {}): Report {
  const report = ReportSchema.parse(input);
  if (context.incidentId && report.incidentId !== context.incidentId) throw new Error("Report incident identity does not match the persisted incident.");
  if (context.expectedState && report.ruleState !== context.expectedState) throw new Error("Report rule state does not match the deterministic rule evaluation.");
  if (context.expectedState === "UNKNOWN" && report.finding === "supported") throw new Error("Unsupported conclusion for UNKNOWN evidence.");
  if (report.observations.some((id) => !observations.has(id))) throw new Error("Report cites an unknown observation.");
  if (report.claims.some((claim) => claim.observationIds.some((id) => !report.observations.includes(id)))) throw new Error("Claim cites an observation outside the report evidence set.");
  for (const claim of report.claims) {
    for (const id of claim.observationIds) {
      if (!observations.has(id)) throw new Error("Claim cites unknown observation " + id);
    }
  }
  if (context.current && !report.observations.includes(context.current.id)) throw new Error("Report omits the current incident observation.");
  if (context.baseline && !report.observations.includes(context.baseline.id)) throw new Error("Report omits the approved historical baseline.");
  if (context.rule) {
    for (const observationId of report.observations) {
      const observation = observations.get(observationId);
      if (!observation) continue;
      if (observation.mint !== context.rule.mint || observation.metric !== context.rule.metric || observation.poolId !== context.rule.poolIds[0]) throw new Error("Report cites evidence outside the approved rule identity.");
    }
  }
  const numberPattern = /-?\d+(?:\.\d+)?/g;
  const closeEnough = (actual: number, expected: number): boolean => Math.abs(actual - expected) <= Math.max(0.000001, Math.abs(expected) * 0.0001);
  for (const claim of report.claims) {
    const figures = claim.text.match(numberPattern) ?? [];
    if (figures.length && claim.facts.length === 0) throw new Error("Numeric claim must include deterministic fact metadata.");
    const claimFactValues: number[] = [];
    for (const fact of claim.facts) {
      let expected: number | null = null;
      if (fact.kind === "value") {
        if (!fact.observationId || !claim.observationIds.includes(fact.observationId)) throw new Error("Value fact is not linked to the claim evidence.");
        const observation = observations.get(fact.observationId);
        if (!observation || observation.value === null || observation.unit !== fact.unit) throw new Error("Value fact does not match a measured observation.");
        expected = observation.value;
      } else {
        if (!fact.fromObservationId || !fact.toObservationId || !claim.observationIds.includes(fact.fromObservationId) || !claim.observationIds.includes(fact.toObservationId)) throw new Error("Percentage fact is not linked to both observations.");
        const from = observations.get(fact.fromObservationId);
        const to = observations.get(fact.toObservationId);
        expected = percentChange(to?.value ?? null, from?.value ?? null);
        if (expected === null || fact.unit !== "%") throw new Error("Percentage fact cannot be computed from the cited observations.");
      }
      if (expected === null || !closeEnough(fact.value, expected)) throw new Error("Numeric fact does not match the cited observation values.");
      claimFactValues.push(fact.value);
    }
    if (figures.some((figure) => !claimFactValues.some((value) => closeEnough(Number(figure), value)))) {
      throw new Error("Numeric claim contains a value that is not supported by its deterministic facts.");
    }
  }
  const nonClaimText = [report.impactScope, report.suggestedReviewStep, ...report.uncertainty];
  if (nonClaimText.some((text) => /-?\d+(?:\.\d+)?/.test(text))) throw new Error("Numeric statements must live in cited claims.");
  const allText = [...report.claims.map((claim) => claim.text), ...nonClaimText].join(" ");
  const unsupportedSemantic = /\b(?:caused by|because of|due to|owner(?:ship)?|intent|execut(?:ed|ion)|broadcast|withdrew|withdrawal|migrat(?:ed|ion)|traded)\b/i;
  if (unsupportedSemantic.test(allText) && !/\b(?:unknown|unavailable|cannot establish|does not establish|not proven|not proved|not evidence of)\b/i.test(allText)) {
    throw new Error("Report contains an unsupported causal, ownership, execution or liquidity-movement conclusion.");
  }
  return report;
}

export function safeRule(input: unknown): Rule {
  return RuleSchema.parse(input);
}
