# Sanitized endpoint matrix

Observed 2026-12-09 UTC from the managed environment. Credentials and raw response bodies are intentionally not stored.

| Provider | Request | Status | Sanitized response shape | Anchor use |
| --- | --- | --- | --- | --- |
| CoinGecko Analyst | GET token endpoint for the Solana wrapped SOL mint with server header | 200 | data.id, data.type, data.attributes, data.relationships | token and pool market intelligence |
| Helius | JSON-RPC getVersion against mainnet endpoint | 200 | jsonrpc, result.feature-set, result.solana-core | mainnet capability check |
| Jupiter | GET Swap V2 order for SOL to USDC, amount 1000000, no taker | 200 | inAmount, outAmount, routePlan, router, requestId | quote-only exit estimate |
| OpenAI | GET v1/models | 200 | object=list, data[] | model access check |

These checks prove access and response shape only. They do not prove a complete wallet history, a historical fair-execution benchmark or a deployed scheduled run.
