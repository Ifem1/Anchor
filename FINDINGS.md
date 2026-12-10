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
- Agent investigations execute an allowlisted, bounded and evidence-adaptive tool set, persist start/end/status/output traces, cite stored observations and reject unsupported numeric conclusions. OpenAI is the only model provider; deterministic fallback is labeled and conservative.
- OpenAI receives the strict `anchor.report.v1` JSON Schema plus the engine's deterministic rule state, observation IDs and exact value/percentage facts. A live persisted investigation passed with `status=validated`, `mode=openai` and `schemaVersion=anchor.report.v1`; separate unattended runs that supplied invalid arithmetic remain recorded as rejected fallbacks.
- Numerical report facts are now recomputed from cited observation values; percentages, incident IDs, rule states and cross-pool coverage are rejected when inconsistent. A missing pool is represented as partial/unavailable evidence and cannot be summed into artificial deterioration.
- Historical baseline queries are bounded by the full requested lookback/tolerance window and indexed by observed time; rule schedules have independent leases, heartbeat renewal, transactional incident/timeline creation and persisted recovery state.
- Tool plans adapt to the evidence (pool-event analysis only when cross-pool context is relevant; Jupiter only when a verified wallet amount exists). Provider calls use D1 budgets, short-lived caching and in-flight coalescing; zero-budget mode fails closed.
- Sessions are origin-bound, single-use and atomically claimed; production cookies are httpOnly/Secure/SameSite=None for the cross-site Vercel-to-Worker session, with exact-origin CORS protection. Public routes use D1-backed rate limits, private routes enforce ownership, and internal monitoring requires a secret. Scheduler leases and idempotent incident keys protect concurrent runs.
- Contract tests now cover live providers and deployed read-only routes; unit/adversarial tests cover lookback, stale/future observations, identity mismatches and evidence rejection; D1 schema checks, scheduler concurrency, fresh-build gates and desktop/mobile Playwright tests are wired into GitHub Actions.
- CI now runs the lease-concurrency contract, 168-hour baseline test, adversarial numerical/cross-pool cases and cryptographic signed-wallet authentication on desktop and mobile viewports. A protected optional production lifecycle smoke can be enabled with the repository variable `ANCHOR_ENABLE_LIVE_PRODUCTION_TESTS=true` without placing provider credentials in the repository.

The corrected production journey and the Cron evidence are recorded in `evidence/production-verification.json` and `evidence/scheduler-run.json`. Manual monitor calls are never represented as unattended Cron evidence.

## Verified deployment evidence on 2026-12-10 UTC

- Public Worker: `https://anchor-api.anchor-lifecycle.workers.dev`.
- Public web app: `https://anchor-solana-agent.vercel.app`.
- Cloudflare D1 database `anchor-db` is bound to the Worker and the initial schema was applied remotely.
- Worker health returned HTTP 200 with all four provider secrets and D1 configured; the response also confirmed `readOnly: true`, `quoteOnly: true`, and `automatedTrading: false`.
- Worker provider routes returned live CoinGecko market data, a live Jupiter amount-specific quote, a live Helius wallet snapshot and a live Helius transaction audit.
- OpenAI strict structured output was verified with `gpt-4o-mini`; a live persisted report passed the `anchor.report.v1` schema, deterministic incident/rule-state checks and exact numerical fact checks. Invalid model arithmetic was rejected and retained as a fallback record.
- The unauthenticated internal monitor route returned HTTP 401 after `INTERNAL_CRON_SECRET` was installed. Manual monitor runs are not counted as Cron proof.
- Cron is configured as `*/30 * * * *`. D1 contains timestamped unattended `cloudflare-cron` runs, including a real breach selecting and completing one due watch with four provider requests and zero scheduler failures. The associated invalid model percentage was rejected rather than upgraded to success. A separate controlled-live run passed strict OpenAI validation; the two evidence modes are explicitly separated in `evidence/scheduler-run.json`.
- The scheduler code and deterministic fact contract are deployed; the remote D1 additive migration is applied. Rule-level leases renew during provider work, and failed investigations remain recoverable with persisted lease/recovery state.

## Remaining verification limits

- Wallet and transaction checks use public mainnet data; no user wallet was funded or requested.
- A concrete live signature audit is recorded only for a public fixture; private ownership is never inferred from address entry.
- Exact provider quota and CoinGecko Analyst entitlement should continue to be monitored in production.

## Product decisions

- COINGECKO_PRO_API_KEY is the runtime name used by this build; it maps to the managed COINGECKO_PRO_API_KEY variable already present in the environment.
- No wallet custody, transaction construction, /execute, /submit, sendTransaction or private-key parsing exists in production code.
- The frontend includes a labeled comparative replay path so the interaction remains demonstrable without funding a wallet or waiting for a market breach, while live pages remain live-only.
- `evidence/comparison.json` is the comparative decision artifact: it keeps ordinary alerts as a threshold-only control and shows Anchor's materially different outputs—thesis-specific state, exact evidence, explicit uncertainty, wallet exposure and quote-only review—using labeled replay cases.

## Final UI refinement verification boundary — 2026-12-10 UTC

- The redesigned console is in main at `153f7c7` before the final deployment fix. It exposes the persisted MET/BREACHED/UNKNOWN evaluation record, historical/current values, coverage and observation references; separates scheduler status from financial evaluation; shows baseline-building/cadence semantics; surfaces bounded agent activity and evidence refs; links CoinGecko attribution; and binds the quote UI to the wallet and expiry metadata.
- The final local and production checks are recorded in `evidence/production-verification.json`: lint, typecheck, 28-test unit/adversarial/replay suite, D1 schema, scheduler concurrency, read-only guard, fresh build, 12-test Chromium/Firefox matrix, live deployed contract gate and authenticated production lifecycle all pass.
- Wrangler authenticated successfully using the environment-only token. Remote migration `0005_evaluation_quote_provenance.sql` is applied, Worker deployment `4a203936-7cc1-4430-8bd1-e1f597c8eafc` is live, `/v1/notifications` is served, and the existing `*/30 * * * *` scheduled handler remains active. A post-deploy incident-list D1 column mismatch was detected by the production smoke, fixed in source and redeployed; it is included in the final verification record.
- Evidence remains separated: live mainnet/provider and deployed Cron observations are distinct from controlled-live validation and deterministic replay. No secret value, wallet funding, transaction construction or broadcast is included.

## Post-rollout Cron and D1 verification — 2026-12-10 UTC

- The first post-deployment due cycle is independently persisted in D1 as scheduler run `scheduler_eaecfb9a353a408790116ab3b772f0ee` (`cloudflare-cron`, completed, 1/1 selected/completed, 1 breach, zero failures).
- Evaluation `evaluation_be576ae2ab6e46679763e16c7104e5de` links to that scheduler run and stores the exact CoinGecko observation IDs, baseline/current values, complete pool coverage and timestamp. The incident notification is persisted separately and remains unread until the authenticated owner acknowledges it.
- Investigation `run_1ceadf8f5bcd48c0b47cf7d7a9797bed` is a live unattended OpenAI validation with five bounded calls, two observation references and `anchor.report.v1` schema validation. This closes the prior boundary where only pre-rollout Cron rows were available.
