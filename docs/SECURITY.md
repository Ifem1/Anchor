# Security and privacy

- Provider keys and session secrets are Worker secrets only. No NEXT_PUBLIC_ variable contains a credential.
- CORS accepts only ALLOWED_ORIGINS; JSON bodies are size-limited and validated before provider calls.
- Provider URLs are constants selected by server configuration. Model output cannot provide a URL.
- The production code has no private-key parsing, transaction construction, sendTransaction, Jupiter /execute or /submit.
- Sessions are opaque, random, httpOnly cookies with SameSite=Lax and expiry. Signed login challenges are one-use, short-lived and origin-bound; address analysis itself does not imply ownership.
- Public routes never return private notes, rules or incidents. Private writes require a session and ownership checks.
- Scheduler writes are protected by a secret internal header and a D1 lease. Duplicate cycles merge by position/rule/window idempotency.
- Raw provider dumps and secrets are excluded from Git. Evidence files contain only sanitized shapes and derived observations permitted for reproduction.
- User-facing copy avoids guarantees, safe labels, unproven actor attribution, reconstructed historical proceeds and financial advice.

The application provides export and delete controls for private app records. Public blockchain history is external data and cannot be deleted by Anchor.
