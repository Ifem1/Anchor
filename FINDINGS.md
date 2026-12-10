# Anchor findings

This file separates documented expectations from actual verification. It is intentionally conservative.

## Observed live on 2026-12-09 UTC

| Provider | Check | Result |
| --- | --- | --- |
| CoinGecko Analyst | GET /api/v3/onchain/networks/solana/tokens/SOL with x-cg-pro-api-key | HTTP 200; JSON envelope contained data with id, type, attributes, relationships. |
| Helius | Mainnet JSON-RPC getVersion | HTTP 200; JSON-RPC result contained feature-set and solana-core. |
| Jupiter | Swap V2 GET /swap/v2/order with SOL → USDC, amount=1000000, no taker | HTTP 200; normalized inAmount, outAmount, routePlan, router, requestId fields present. |
| OpenAI | GET /v1/models | HTTP 200; model list returned. The runtime uses the configured model only after a model-specific call succeeds. |

No key values are stored in this repository. Response bodies were not copied into evidence; only sanitized shape and status metadata are retained.

## Verified deployment evidence on 2026-12-10 UTC

- Public Worker: `https://anchor-api.anchor-lifecycle.workers.dev`.
- Public web app: `https://anchor-solana-agent.vercel.app`.
- Cloudflare D1 database `anchor-db` is bound to the Worker and the initial schema was applied remotely.
- Worker health returned HTTP 200 with all four provider secrets and D1 configured; the response also confirmed `readOnly: true`, `quoteOnly: true`, and `automatedTrading: false`.
- Worker provider routes returned live CoinGecko market data, a live Jupiter amount-specific quote, a live Helius wallet snapshot and a live Helius transaction audit.
- OpenAI model-specific JSON output was verified with `gpt-4o-mini`; the call was bounded and returned a schema-shaped response.
- The unauthenticated internal monitor route returned HTTP 401 after `INTERNAL_CRON_SECRET` was installed. Manual monitor runs are not counted as Cron proof.
- Cron is configured as `*/30 * * * *`. An unattended Cron invocation is still tracked separately in `evidence/scheduler-run.json` and will not be claimed until its D1 write is observed.

## Remaining verification limits

- Wallet and transaction checks use public mainnet data; no user wallet was funded or requested.
- A concrete live signature audit is recorded only for a public fixture; private ownership is never inferred from address entry.
- Exact provider quota and CoinGecko Analyst entitlement should continue to be monitored in production.

## Product decisions

- COINGECKO_PRO_API_KEY is the runtime name used by this build; it maps to the managed COINGECKO_PRO_API_KEY variable already present in the environment.
- No wallet custody, transaction construction, /execute, /submit, sendTransaction or private-key parsing exists in production code.
- The frontend includes a labeled replay path so the interaction remains demonstrable without funding a wallet, while live pages remain live-only.
