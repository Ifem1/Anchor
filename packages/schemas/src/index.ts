import { z } from "zod";

export const Network = z.literal("mainnet-beta");
export const RuleState = z.enum(["MET", "BREACHED", "UNKNOWN", "PAUSED"]);
export const Finding = z.enum(["supported", "contradicted", "inconclusive"]);
export const Source = z.enum(["coingecko", "helius", "solana-rpc", "jupiter", "openai", "replay"]);

export const RuleSchema = z.object({
  network: Network,
  mint: z.string().min(32).max(64),
  metric: z.enum(["selected_pool_liquidity_usd", "pool_trade_count", "pool_volume_usd", "selected_pool_share_pct", "cross_pool_liquidity_usd"]),
  poolIds: z.array(z.string().min(1)).min(1).max(3),
  lookbackHours: z.number().int().min(1).max(168),
  baselineToleranceMinutes: z.number().int().min(5).max(1440).default(120),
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
  context: z.object({
    pools: z.array(z.object({ id: z.string(), liquidityUsd: z.number().finite().nullable(), volume24hUsd: z.number().finite().nullable(), tradeCount24h: z.number().finite().nullable() })).max(20),
    totalLiquidityUsd: z.number().finite().nullable(),
    knownLiquidityUsd: z.number().finite().nullable().optional(),
    coverageStatus: z.enum(["complete", "partial", "unavailable"]).optional(),
    coveredPoolCount: z.number().int().nonnegative().optional(),
    requestedPoolCount: z.number().int().nonnegative().optional(),
    missingPoolIds: z.array(z.string()).optional(),
    trackedPoolIds: z.array(z.string()).optional(),
    poolSetId: z.string().optional(),
    evidenceLevel: z.enum(["reserve-only", "onchain-event"]).optional(),
  }).optional(),
});
export type Observation = z.infer<typeof ObservationSchema>;

export const ClaimFactSchema = z.object({
  kind: z.enum(["value", "percent_change"]),
  observationId: z.string().nullable().optional(),
  fromObservationId: z.string().nullable().optional(),
  toObservationId: z.string().nullable().optional(),
  value: z.number().finite(),
  unit: z.string().min(1).max(32),
});
export type ClaimFact = z.infer<typeof ClaimFactSchema>;

export const ClaimSchema = z.object({
  kind: z.enum(["measurement", "context", "limitation"]),
  observationIds: z.array(z.string()).min(1),
  text: z.string().min(1).max(500),
  facts: z.array(ClaimFactSchema).max(8).default([]),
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
  walletAddress: z.string().nullable(),
  inputMint: z.string(),
  outputMint: z.string(),
  inputAmountRaw: z.string(),
  outputAmountRaw: z.string().nullable(),
  outputDecimals: z.number().int().nullable(),
  receivedAt: z.string(),
  expiresAt: z.string(),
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
