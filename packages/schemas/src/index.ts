import { z } from "zod";

export const Network = z.literal("mainnet-beta");
export const RuleState = z.enum(["MET", "BREACHED", "UNKNOWN", "PAUSED"]);
export const Finding = z.enum(["supported", "contradicted", "inconclusive"]);
export const Source = z.enum(["coingecko", "helius", "solana-rpc", "jupiter", "openai", "replay"]);

export const RuleSchema = z.object({
  network: Network,
  mint: z.string().min(32).max(64),
  metric: z.enum(["selected_pool_liquidity_usd", "pool_trade_count", "pool_volume_usd"]),
  poolIds: z.array(z.string().min(1)).min(1).max(3),
  lookbackHours: z.number().int().min(1).max(168),
  operator: z.enum(["percent_change_below", "percent_change_above"]),
  thresholdPercent: z.number().finite().min(-99.99).max(99.99),
  source: z.literal("coingecko_onchain_pool_snapshots"),
  maxObservationAgeMinutes: z.number().int().min(10).max(1440),
  missingData: z.literal("UNKNOWN"),
});
export type Rule = z.infer<typeof RuleSchema>;

export const ObservationSchema = z.object({
  id: z.string(),
  source: Source,
  metric: z.string(),
  mint: z.string(),
  poolId: z.string().nullable(),
  value: z.number().finite().nullable(),
  unit: z.string(),
  observedAt: z.string(),
  receivedAt: z.string(),
  provenance: z.string(),
  status: z.enum(["live", "replay", "unavailable"]),
});
export type Observation = z.infer<typeof ObservationSchema>;

export const ClaimSchema = z.object({
  kind: z.enum(["measurement", "context", "limitation"]),
  observationIds: z.array(z.string()).min(1),
  text: z.string().min(1).max(500),
});
export type Claim = z.infer<typeof ClaimSchema>;

export const ReportSchema = z.object({
  incidentId: z.string(),
  ruleState: RuleState,
  finding: Finding,
  observations: z.array(z.string()),
  claims: z.array(ClaimSchema),
  impactScope: z.string().max(500),
  uncertainty: z.array(z.string().max(240)).max(8),
  suggestedReviewStep: z.string().max(300),
  followUpAt: z.string().nullable(),
});
export type Report = z.infer<typeof ReportSchema>;

export const QuoteSchema = z.object({
  id: z.string(),
  inputMint: z.string(),
  outputMint: z.string(),
  inputAmountRaw: z.string(),
  outputAmountRaw: z.string().nullable(),
  outputDecimals: z.number().int().nullable(),
  receivedAt: z.string(),
  router: z.string().nullable(),
  priceImpactPct: z.string().nullable(),
  routePlan: z.array(z.unknown()).nullable(),
  status: z.enum(["quoted", "no-route", "unavailable"]),
  message: z.string().nullable(),
});
export type Quote = z.infer<typeof QuoteSchema>;

export const RuleProposalSchema = RuleSchema.extend({
  plainEnglish: z.string(),
  rationale: z.string(),
});
export type RuleProposal = z.infer<typeof RuleProposalSchema>;
