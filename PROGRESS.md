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
- Remote D1 migrations through `0005_evaluation_quote_provenance.sql` are applied. Worker deployment `4a203936-7cc1-4430-8bd1-e1f597c8eafc` is live at the existing `anchor-api` service with the existing D1 binding, secrets, variables and `*/30 * * * *` Cron. The public Vercel alias remains the frontend/API origin pair; production authenticated smoke, live deployed contracts and the 12-test Chromium/Firefox matrix pass after the rollout.

## Verification boundary

- Cloudflare Cron is configured at `*/30 * * * *`, the scheduled handler is deployed, and `evidence/scheduler-run.json` contains the timestamped D1 proof of an unattended run that selected and completed one due watch with zero failures.
- Manual monitor execution remains secured by `INTERNAL_CRON_SECRET` and is not counted as Cron proof. A temporary verification route used only for the strict live proof was removed and its secret deleted.
- The normal `*/30` Cron schedule is restored. Missing or rejected runs remain visible as failures; neither is presented as a successful validated investigation.

## Status language

“Live” means an actual provider response or deployed run with a timestamped evidence record. “Replay” means a deterministic fixture. “Unavailable” means the underlying provider or entitlement was not verified; it is never rendered as zero or safe.

## Final UI refinement boundary — 2026-12-10 UTC

- Commit `94b97ca3d5946141ffa275ca245d92dd6049965c` redesigns the public console around the Decision Timeline and exposes persisted evaluation provenance, scheduler/evaluation separation, agent traces, notification state, CoinGecko attribution and stale Jupiter quote handling.
- The fresh Next.js build, local D1 migration/schema contract, lint, typecheck, unit/adversarial/replay suite, scheduler lease contract, read-only guard, fresh-build replay, live deployed contract gate, authenticated production lifecycle and full 12-test Chromium/Firefox Playwright matrix passed, including desktop/mobile public exploration and signed-session checks. Current screenshots are in `evidence/screenshots/` and the rollout boundary is in `evidence/production-verification.json`.
- Wrangler authentication is verified against the expected Cloudflare account. Remote migration `0005_evaluation_quote_provenance.sql` applied successfully, and Worker deployment `4a203936-7cc1-4430-8bd1-e1f597c8eafc` is live with `*/30 * * * *`. The production notification route and exact quote provenance path are now observed live; the incident-list D1 query regression found by the post-deploy smoke was fixed and redeployed.
- The frontend/backend boundary is independently checked from the public Vercel origin against the public Worker: cross-site signed sessions, authenticated lifecycle calls, CoinGecko market data, Solana wallet evidence and quote provenance all pass without funding or custody.

## Post-rollout production verification — 2026-12-10 UTC

- The first due tick after deployment persisted `scheduler_eaecfb9a353a408790116ab3b772f0ee` with `trigger=cloudflare-cron`, one selected/completed/breached rule, zero failures, 22,525 ms wall-clock telemetry, 46 estimated D1 queries and four provider requests.
- The same unattended run persisted evaluation `evaluation_be576ae2ab6e46679763e16c7104e5de` as `BREACHED`, linked to the scheduler run, with exact baseline/current observations, complete pool-set coverage and deterministic change data. It created notification `notification_91d864877bcf4fb48463939763174534`.
- Investigation `run_1ceadf8f5bcd48c0b47cf7d7a9797bed` completed with `status=validated`, `mode=openai`, `schemaVersion=anchor.report.v1`, five bounded tool calls and two observation references. This is live unattended evidence, not replay or a manual monitor invocation.

## Raw production demonstration capture — 2026-12-11 UTC

- Recorded ten separate MP4 scenes and one combined 160.57-second MP4 from the deployed Vercel application at 1920×1080, 30 fps, with no narration, music or overlays. The timestamped scene manifest is `evidence/demo/raw-production-20261211T115605Z/scene-manifest.json`.
- Live scenes cover landing, Ed25519 message authentication, a public Solana/Helius wallet snapshot, CoinGecko pool evidence, thesis/rule approval, a Jupiter quote-only estimate, the private Decision Timeline and mobile exploration. The temporary authentication signer was generated in memory; no funding, custody or transaction broadcast occurred.
- Monitoring/notification and investigation-evidence scenes are intentionally labeled `controlled-replay-in-production-ui` in the manifest and product UI. They are not presented as live observations; the separate live unattended Cron/D1 evidence above remains the source of truth for autonomous execution.
- Added a separate 77.9-second silent showcase cut at `evidence/demo/anchor-showcase-20261211/anchor-showcase-cut.mp4`. This edited cut improves narrative pacing and visual emphasis while preserving the raw footage, live/replay boundary and read-only claim set.
- Added an 87.87-second ElevenLabs-narrated version at `evidence/demo/anchor-showcase-20261211/anchor-showcase-voiceover.mp4`. The voiceover uses the checked-in script, contains no music, keeps controlled replay explicitly labeled, and uses the runtime-only `ELEVENLABS_API_KEY`; no credential is stored in the repository.
- Added a separate 87.87-second narrated cut with an original procedural ambient/electronic background bed at `evidence/demo/anchor-showcase-20261211/anchor-showcase-voiceover-music.mp4`. The bed is sidechain-ducked under the voice, limited to avoid clipping, and is not sourced from copyrighted music.
