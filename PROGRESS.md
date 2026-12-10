# Anchor build progress

Updated 2026-12-10 UTC.

## Completed

- Read the authoritative product specification and technical handover.
- Confirmed all four managed runtime keys are present without exposing values.
- Live provider spike: CoinGecko token endpoint, Helius getVersion, Jupiter Swap V2 /order without taker, and OpenAI /v1/models all returned HTTP 200.
- Created and tested the read-only full-stack product, including D1 schema, evidence-bound rule engine, bounded OpenAI investigator, signed-session API, quote-only Jupiter path, responsive UI and replay demo.
- Deployed Cloudflare Worker + D1 at https://anchor-api.anchor-lifecycle.workers.dev and Next.js/Vercel at https://anchor-solana-agent.vercel.app.
- Published the public repository at https://github.com/Ifem1/Anchor.
- Captured desktop/mobile screenshots and a scripted WebM demo in `evidence/`.
- Resolved the independent-review gaps across wallet authentication, persistent positions, exact CoinGecko pool rules, Helius SPL/Token-2022 aggregation, wallet-scoped transaction deltas, bounded agent tools, incident/rule lifecycles, D1 rate limits, scheduler leases and evidence validation.
- Added real provider/deployed contract tests, adversarial engine tests, D1 schema tests, production auth smoke coverage, desktop/mobile Playwright coverage and GitHub Actions CI.
- Verified the deployed signed journey with a real Ed25519 challenge: persisted position → OpenAI-backed proposal → approval → rule pause/resume/delete → position pause/resume → export → incident listing → delete → logout/replay rejection.
- Verified timestamped unattended Cloudflare Cron invocations persisted in D1, including a breach run at `2026-12-10T11:05:28.831Z`. The invalid model percentage was rejected by deterministic validation. A separate controlled-live run at `2026-12-10T11:00:34.809Z` passed strict OpenAI validation with real CoinGecko/Helius evidence. The temporary probe was restored to the production `*/30 * * * *` cadence.
- GitHub Actions run 19 passed on the final evidence commit, testing the newly built application with lint, typecheck, unit/adversarial tests, local D1 schema and lease contract, read-only guard, production build, fresh-build replay and desktop/mobile Playwright.
- Hardened commits add deterministic numerical fact validation, complete lookback retrieval, cross-pool coverage classification, adaptive tool plans, provider cache/budget/coalescing safeguards, rule-level scheduler leases/renewal, transactional incident persistence and recovery markers, strict OpenAI structured output, plus signed-wallet desktop/mobile browser tests and the D1 lease-concurrency contract.
- Remote D1 migration `0003_scheduler_provider_hardening.sql` is applied. Worker deployment `7e36d5826d4a40228cf861c5fbb3f742` and Vercel production commit `5d0dd3681d8dc0776061c2df6f121f56804cc631` are live. Real provider/deployed contracts, production authenticated smoke and five Playwright journeys pass after deployment.

## Verification boundary

- Cloudflare Cron is configured at `*/30 * * * *`, the scheduled handler is deployed, and `evidence/scheduler-run.json` contains the timestamped D1 proof of an unattended run that selected and completed one due watch with zero failures.
- Manual monitor execution remains secured by `INTERNAL_CRON_SECRET` and is not counted as Cron proof. A temporary verification route used only for the strict live proof was removed and its secret deleted.
- The normal `*/30` Cron schedule is restored. Missing or rejected runs remain visible as failures; neither is presented as a successful validated investigation.

## Status language

“Live” means an actual provider response or deployed run with a timestamped evidence record. “Replay” means a deterministic fixture. “Unavailable” means the underlying provider or entitlement was not verified; it is never rendered as zero or safe.

## Final UI refinement boundary — 2026-12-10 UTC

- Commit `94b97ca3d5946141ffa275ca245d92dd6049965c` redesigns the public console around the Decision Timeline and exposes persisted evaluation provenance, scheduler/evaluation separation, agent traces, notification state, CoinGecko attribution and stale Jupiter quote handling.
- The fresh Next.js build, local D1 migration/schema contract, lint, typecheck, unit/adversarial/replay suite, scheduler lease contract, read-only guard, fresh-build replay, and full 12-test Chromium/Firefox Playwright matrix passed, including desktop/mobile public exploration and signed-session checks. Current screenshots are in `evidence/screenshots/` and the exact boundary is in `evidence/final-ui-verification.json`.
- Vercel production is READY on the corrected UI commit. The Worker still returns `404` for the new notifications route, proving that the additive Worker/D1 rollout has not yet been observed live. The Cloudflare connector returned an internal control-plane error and Wrangler has no authenticated token in this environment, so the Worker upload and migration `0005_evaluation_quote_provenance.sql` remain pending.
- This is a deliberate non-completion state: local implementation evidence and the redesigned Vercel experience are not being represented as a completed live backend deployment.
