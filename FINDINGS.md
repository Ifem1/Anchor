# Anchor findings

This file separates documented expectations from actual verification. It is intentionally conservative.

## Observed live on 2026-12-09 to 2026-12-10 UTC

| Provider | Check | Result |
| --- | --- | --- |
| CoinGecko Analyst | GET /api/v3/onchain/networks/solana/tokens/SOL with x-cg-pro-api-key | HTTP 200; JSON envelope contained data with id, type, attributes, relationships. |
| Helius | Mainnet JSON-RPC getVersion | HTTP 200; JSON-RPC result contained feature-set and solana-core. |
| Jupiter | Swap V2 GET /swap/v2/order with SOL → USDC, amount=1000000, no taker | HTTP 200; normalized inAmount, outAmount, routePlan, router, requestId fields present. |
| OpenAI | GET /v1/models | HTTP 200; model list returned. The runtime uses the configured model only after a model-specific call succeeds. |

No key values are stored in this repository. Response bodies were not copied into evidence; only sanitized shape and status metadata are retained.

## Independent-review remediations

- The frontend now owns the complete private journey: Wallet Standard-compatible signed session, persistent positions, thesis note, exact CoinGecko pool rule proposal, approval, pause/resume/delete, export, incident list and decision timeline.
- Baselines are selected by the nearest observation at or before the approved lookback target with an explicit tolerance. Current freshness is evaluated from receipt time; historical baselines are not incorrectly rejected because their receipt is old. Metric, mint and exact pool identity must match.
- CoinGecko is the market-intelligence source for token context, top-pool relationships, liquidity/volume/trade mappings, cross-pool liquidity and pool-share migration context. Jupiter remains a size-aware quote-only support layer.
- Helius/Solana reads both SPL Token and the canonical Token-2022 program, aggregates balances by mint and scopes transaction token deltas to the requested owner when supplied.
- Agent investigations execute an allowlisted, bounded tool set, persist start/end/status/output traces, cite stored observations and reject unsupported numeric conclusions. OpenAI is the only model provider; deterministic fallback is labeled and conservative.
- Numerical report facts are now recomputed from cited observation values; percentages, incident IDs, rule states and cross-pool coverage are rejected when inconsistent. A missing pool is represented as partial/unavailable evidence and cannot be summed into artificial deterioration.
- Historical baseline queries are bounded by the full requested lookback/tolerance window and indexed by observed time; rule schedules have independent leases, heartbeat renewal, transactional incident/timeline creation and persisted recovery state.
- Tool plans adapt to the evidence (pool-event analysis only when cross-pool context is relevant; Jupiter only when a verified wallet amount exists). Provider calls use D1 budgets, short-lived caching and in-flight coalescing; zero-budget mode fails closed.
- Sessions are origin-bound, single-use and atomically claimed; production cookies are httpOnly/Secure/SameSite=None for the cross-site Vercel-to-Worker session, with exact-origin CORS protection. Public routes use D1-backed rate limits, private routes enforce ownership, and internal monitoring requires a secret. Scheduler leases and idempotent incident keys protect concurrent runs.
- Contract tests now cover live providers and deployed read-only routes; unit/adversarial tests cover lookback, stale/future observations, identity mismatches and evidence rejection; D1 schema checks and desktop/mobile Playwright tests are wired into GitHub Actions.
- CI now runs the lease-concurrency contract, 168-hour baseline test, adversarial numerical/cross-pool cases and cryptographic signed-wallet authentication on desktop and mobile viewports. A protected optional production lifecycle smoke can be enabled with the repository variable `ANCHOR_ENABLE_LIVE_PRODUCTION_TESTS=true` without placing provider credentials in the repository.

The corrected production journey and the Cron evidence are recorded in `evidence/production-verification.json` and `evidence/scheduler-run.json`. Manual monitor calls are never represented as unattended Cron evidence.

## Verified deployment evidence on 2026-12-10 UTC

- Public Worker: `https://anchor-api.anchor-lifecycle.workers.dev`.
- Public web app: `https://anchor-solana-agent.vercel.app`.
- Cloudflare D1 database `anchor-db` is bound to the Worker and the initial schema was applied remotely.
- Worker health returned HTTP 200 with all four provider secrets and D1 configured; the response also confirmed `readOnly: true`, `quoteOnly: true`, and `automatedTrading: false`.
- Worker provider routes returned live CoinGecko market data, a live Jupiter amount-specific quote, a live Helius wallet snapshot and a live Helius transaction audit.
- OpenAI model-specific JSON output was verified with `gpt-4o-mini`; the call was bounded and returned a schema-shaped response.
- The unauthenticated internal monitor route returned HTTP 401 after `INTERNAL_CRON_SECRET` was installed. Manual monitor runs are not counted as Cron proof.
- Cron is configured as `*/30 * * * *`. A controlled temporary minutely probe produced a persisted `cloudflare-cron` D1 run selecting and completing one due watch with zero failures; the production cadence was restored and the proof is recorded in `evidence/scheduler-run.json`.
- The new scheduler code has been deployed and the remote D1 additive migration is applied. A controlled-live breach fixture is being verified against the normal production cadence; it will be recorded only if the scheduled Worker persists a breach and investigation from real CoinGecko observations.

## Remaining verification limits

- Wallet and transaction checks use public mainnet data; no user wallet was funded or requested.
- A concrete live signature audit is recorded only for a public fixture; private ownership is never inferred from address entry.
- Exact provider quota and CoinGecko Analyst entitlement should continue to be monitored in production.

## Product decisions

- COINGECKO_PRO_API_KEY is the runtime name used by this build; it maps to the managed COINGECKO_PRO_API_KEY variable already present in the environment.
- No wallet custody, transaction construction, /execute, /submit, sendTransaction or private-key parsing exists in production code.
- The frontend includes a labeled replay path so the interaction remains demonstrable without funding a wallet, while live pages remain live-only.
- `evidence/comparison.json` is the comparative decision artifact: it keeps ordinary alerts as a threshold-only control and shows Anchor's materially different outputs—thesis-specific state, exact evidence, explicit uncertainty, wallet exposure and quote-only review—using labeled replay cases.
