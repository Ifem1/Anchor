import type { Observation, Report, Rule, RuleProposal } from "@anchor/schemas";
import { ReportSchema, RuleProposalSchema, RuleSchema } from "@anchor/schemas";

export type RuleEvaluation = {
  state: "MET" | "BREACHED" | "UNKNOWN";
  changePct: number | null;
  reason: string;
};

export function percentChange(current: number | null, baseline: number | null): number | null {
  if (current === null || baseline === null || !Number.isFinite(current) || !Number.isFinite(baseline) || baseline === 0) {
    return null;
  }
  return ((current - baseline) / Math.abs(baseline)) * 100;
}

export function evaluateRule(rule: Rule, current: Observation | null, baseline: Observation | null, now = Date.now()): RuleEvaluation {
  if (!current || !baseline) return { state: "UNKNOWN", changePct: null, reason: "A comparable current and baseline observation is required." };
  const currentAge = now - Date.parse(current.receivedAt);
  const baselineAge = now - Date.parse(baseline.receivedAt);
  const maxAge = rule.maxObservationAgeMinutes * 60_000;
  if (!Number.isFinite(currentAge) || !Number.isFinite(baselineAge) || currentAge > maxAge || baselineAge > maxAge) {
    return { state: "UNKNOWN", changePct: null, reason: "One or both observations are stale." };
  }
  if (current.mint !== rule.mint || baseline.mint !== rule.mint || current.poolId !== rule.poolIds[0] || baseline.poolId !== rule.poolIds[0]) {
    return { state: "UNKNOWN", changePct: null, reason: "Observation identity does not match the approved mint and pool." };
  }
  const changePct = percentChange(current.value, baseline.value);
  if (changePct === null) return { state: "UNKNOWN", changePct: null, reason: "The baseline is missing, zero or not comparable." };
  const breached = rule.operator === "percent_change_below" ? changePct <= rule.thresholdPercent : changePct >= rule.thresholdPercent;
  return { state: breached ? "BREACHED" : "MET", changePct, reason: breached ? "The approved boundary was crossed." : "The approved boundary was not crossed." };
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

export function validateReport(input: unknown, observations: Map<string, Observation>): Report {
  const report = ReportSchema.parse(input);
  for (const claim of report.claims) {
    for (const id of claim.observationIds) {
      if (!observations.has(id)) throw new Error("Claim cites unknown observation " + id);
    }
  }
  const numberPattern = /-?\\d+(?:\\.\\d+)?/g;
  for (const claim of report.claims) {
    const figures = claim.text.match(numberPattern) ?? [];
    if (figures.length && !claim.observationIds.some((id) => observations.get(id)?.value !== null)) {
      throw new Error("Numeric claim is not linked to a measured observation.");
    }
  }
  return report;
}

export function safeRule(input: unknown): Rule {
  return RuleSchema.parse(input);
}
