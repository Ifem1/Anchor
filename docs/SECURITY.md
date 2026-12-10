# Security and privacy

- Provider keys and session secrets are Worker secrets only. No NEXT_PUBLIC_ variable contains a credential.
- CORS accepts only ALLOWED_ORIGINS; JSON bodies are size-limited and validated before provider calls.
- Provider URLs are constants selected by server configuration. Model output cannot provide a URL.
- The production code has no private-key parsing, transaction construction, sendTransaction, Jupiter /execute or /submit.
- Sessions are opaque, random, httpOnly cookies with `SameSite=None; Secure` in production because the Vercel and Worker domains are cross-site (local development uses `Lax`). Exact-origin CORS and the origin-bound challenge protect state-changing requests. Signed Ed25519 login challenges are one-use, short-lived and atomically claimed; address analysis itself does not imply ownership.
- Public routes never return private notes, rules or incidents. Private writes require a session and ownership checks.
- Scheduler writes are protected by Cloudflare's scheduled handler, a D1 lease and a persisted `scheduler_runs` ledger. The manual monitor route requires the separate internal secret and is never counted as Cron proof. Duplicate cycles merge by position/rule/window idempotency.
- Scheduler leases renew during provider work, and each approved rule claims an independent lease; this prevents one slow rule from starving other schedules and prevents concurrent execution. Incident creation is transactional and failed investigations have a persisted recovery state.
- Provider and public lookup routes use D1-backed IP buckets, authenticated proposal buckets and global/per-provider hourly budget buckets. Provider responses use bounded cache TTLs and in-flight coalescing. Model calls and agent tools are bounded, server-side and allowlisted. Model output cannot select URLs, tools, evidence IDs or mutations outside the validated contract; deterministic facts recompute every cited value and percentage.
- OpenAI receives a strict JSON Schema with required nullable evidence links and the engine's deterministic rule state/fact set. Incident identity, rule state, observation identity, exact values and percentages are checked again after the model response; an invalid report is persisted as a labeled fallback, never treated as validated.
- Wallet and transaction adapters validate Base58 byte lengths. SPL Token and canonical Token-2022 accounts are fetched separately and aggregated by mint; transaction deltas can be scoped to the requested token-account owner.
- Raw provider dumps and secrets are excluded from Git. Evidence files contain only sanitized shapes and derived observations permitted for reproduction.
- User-facing copy avoids guarantees, safe labels, unproven actor attribution, reconstructed historical proceeds and financial advice.
- Cross-pool context carries coverage status and missing pool IDs. Incomplete coverage is never treated as zero liquidity, and migration/withdrawal classification is unavailable unless both observations cover the same tracked pool set.

The application provides export and delete controls for private app records. Public blockchain history is external data and cannot be deleted by Anchor.
