# Anchor

Anchor is a read-only Solana position intelligence agent for the CoinGecko × Superteam Long Tail Hackathon. It connects one position's observed entry, the holder's thesis, scheduled market checks, autonomous evidence review and quote-only exit context in one Decision Timeline.

The product never signs, broadcasts or constructs transactions. Solana/Helius proves wallet and transaction facts, CoinGecko is the defining market-intelligence layer, Jupiter supplies amount-specific quote estimates, and OpenAI writes bounded evidence reports.

## Run locally

Requirements: Node 20+, npm 10+, and a Cloudflare account only for remote deployment.

~~~
npm ci
cp .env.example .env.local
npm run db:migrate:local
npm run dev:worker
# in a second terminal
npm run dev
~~~

The browser runs at http://localhost:3000; the Worker runs at http://localhost:8787. Provider keys belong in an ignored apps/worker/.dev.vars file for local Worker development or Cloudflare Worker secrets for deployment. Never put provider keys in a NEXT_PUBLIC_ variable.

## Checks

~~~
npm run lint
npm run typecheck
npm test
npm run test:replay
npm run test:integration
npm run build
npm run check:read-only
~~~

test:integration uses live providers only when ANCHOR_LIVE_INTEGRATION=1 is set. Without it, it runs contract and degraded-path tests. Replay fixtures are visibly labeled and never presented as mainnet facts.

## Architecture

- apps/web: responsive Next.js experience.
- apps/worker: Cloudflare Worker REST API, D1 persistence and Cron Trigger.
- packages/engine: exact rule math, state transitions, dedupe and claim validation.
- packages/adapters: provider response types and normalization contracts.
- packages/agent: allowlisted investigation report schema and prompt contract.
- db/migrations: D1 schema.

Read docs/architecture.md, docs/SECURITY.md and docs/OPERATIONS.md for operational details. Live validation and limitations are recorded in FINDINGS.md and the evidence directory.

The deployed evaluation path and captured screenshots/video are in [docs/demo.md](docs/demo.md).

## Deployment

Deploy the Worker with Wrangler after creating the D1 database and setting Worker secrets. Deploy the web app to Vercel with NEXT_PUBLIC_API_URL pointing at the public Worker URL. The deployment guide intentionally keeps the two boundaries separate: upstream secrets stay in Worker runtime storage.

Current public deployment: https://anchor-solana-agent.vercel.app with API at https://anchor-api.anchor-lifecycle.workers.dev.

## Evidence and attribution

The application attributes market claims to CoinGecko and includes timestamps, mint/pool identity and provenance IDs. Jupiter text is always “quote estimate”; a no-route is “exit value unknown”. An imported historical swap without a saved contemporaneous quote remains Tier C transaction evidence, not a fairness verdict.

CoinGecko data is used for token, pool, liquidity, activity and market context. Solana mainnet data is used for wallet balances and confirmed transaction deltas. See the live endpoint matrix in evidence/endpoint-matrix.md.
