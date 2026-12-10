# Operations

## Schedule

The Worker has a */30 * * * * Cron Trigger. Each invocation is bounded by MAX_AGENT_TOOL_CALLS_PER_RUN, per-user position caps and an idempotent D1 lease. A Cron tick is an attempt, not a guarantee that every watch completed. The UI exposes the last attempted and last successful check.

## Degraded behavior

- CoinGecko 429 or 403: keep prior observations, mark the market condition UNKNOWN, and show the entitlement/error category.
- Helius gap: holdings and transaction facts become incomplete; do not claim unchanged exposure.
- Jupiter no route: exit accessibility is unknown; market monitoring continues.
- OpenAI timeout or schema failure: publish a deterministic fact-only investigation marked investigation pending.
- Missed Cron: show the last completed run and next planned attempt.

## Quotas

Requests are cached/coalesced by mint/pool within a cycle. Provider calls are bounded and no raw data resale endpoint is exposed. The Analyst access sunset is shown in the UI with a reduced-data mode plan after 31 Dec 2026.

## Secret rotation

Rotate Worker secrets with Wrangler/Cloudflare secret storage, redeploy, then run the redacted health and provider contract checks. Never put deployment tokens into runtime secrets.

## Incident response

Offchain incident state can be paused or retried. Evidence rows and timeline events are append-only. A bad report is superseded by a new report with a validation outcome rather than erased.
