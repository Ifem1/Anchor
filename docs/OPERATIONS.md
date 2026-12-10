# Operations

## Schedule

The Worker has a `*/30 * * * *` Cron Trigger. Each invocation is bounded by `MAX_AGENT_TOOL_CALLS_PER_RUN`, per-user position caps and an idempotent D1 lease. Every scheduled attempt writes a timestamped `scheduler_runs` row before selecting due watches; failures and heartbeats remain queryable in D1. A Cron tick is an attempt, not a guarantee that every watch completed. The UI exposes the last attempted and last successful check.

## Degraded behavior

- CoinGecko 429 or 403: keep prior observations, mark the market condition UNKNOWN, and show the entitlement/error category.
- Helius gap: holdings and transaction facts become incomplete; do not claim unchanged exposure.
- Jupiter no route: exit accessibility is unknown; market monitoring continues.
- OpenAI timeout or schema failure: publish a deterministic fact-only investigation marked investigation pending.
- Missed Cron: show the last completed run and next planned attempt. Do not turn a missing run into a safe/zero result; inspect the scheduler ledger and Cloudflare Worker Logs.

## Quotas

Requests are bounded by D1-backed public-route buckets, authenticated proposal limits, per-user watch caps, a twenty-rule scheduler batch and `MAX_AGENT_TOOL_CALLS_PER_RUN` / `MAX_AGENT_MODEL_CALLS_PER_RUN`. D1 provider budget buckets enforce both per-provider and global hourly ceilings; token and monetary estimates are enforced before OpenAI work. Public provider responses are cached briefly and identical in-flight requests are coalesced; cache and budget rows are retained only for the bounded cleanup window. `ZERO_BUDGET_MODE=true` fails closed before any provider call and leaves evidence UNKNOWN/deterministic. Reduced-data mode skips nonessential wallet/transaction/quote enrichment while preserving CoinGecko rule evidence. The Analyst access sunset is shown in the UI with a reduced-data mode plan after 31 Dec 2026.

## Secret rotation

Rotate Worker secrets with Wrangler/Cloudflare secret storage, redeploy, then run the redacted health and provider contract checks. Never put deployment tokens into runtime secrets.

## Incident response

Offchain incident state can be paused or retried. Incident creation, notification and breach timeline persistence use one D1 batch; investigation attempts persist adaptive traces, validation results, recovery time, lease ownership and run identity. Evidence rows and timeline events are append-only. A bad report is superseded by a new report with a validation outcome rather than erased. Scheduler rows include bounded wall-clock/D1/provider telemetry; Cloudflare observability remains authoritative for actual Worker CPU.
