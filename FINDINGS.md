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

## Not yet verified

- The actual Cloudflare account has not yet been given a Wrangler CLI session; deployment uses the authorized Cloudflare connector/API when available.
- A deployed Cron invocation, D1 write, and public URL are not complete until deployment evidence is added.
- Wallet and transaction endpoints require a real public address/signature supplied by the user or a stable live fixture; the product keeps unknown history explicit.
- OpenAI model choice and cost ceiling are configured through environment variables and must be confirmed by a bounded structured call during deployment tests.

## Product decisions

- COINGECKO_PRO_API_KEY is the runtime name used by this build; it maps to the managed COINGECKO_PRO_API_KEY variable already present in the environment.
- No wallet custody, transaction construction, /execute, /submit, sendTransaction or private-key parsing exists in production code.
- The frontend includes a labeled replay path so the interaction remains demonstrable without funding a wallet, while live pages remain live-only.
