# Sanitized endpoint matrix

Observed 2026-12-09 to 2026-12-10 UTC from the managed environment and deployed public Worker. Credentials and raw response bodies are intentionally not stored.

| Provider | Request | Status | Sanitized response shape | Anchor use |
| --- | --- | --- | --- | --- |
| CoinGecko Analyst | GET token endpoint for the Solana wrapped SOL mint with server header | 200 | data.id, data.type, data.attributes, data.relationships | token and pool market intelligence |
| Helius | JSON-RPC getVersion against mainnet endpoint | 200 | jsonrpc, result.feature-set, result.solana-core | mainnet capability check |
| Jupiter | GET Swap V2 order for SOL to USDC, amount 1000000, no taker | 200 | inAmount, outAmount, routePlan, router, requestId | quote-only exit estimate |
| OpenAI | GET /v1/models | 200 | object=list, data[] | model access check |
| Deployed Worker | GET /v1/health | 200 | all provider flags true; readOnly/quoteOnly true; automatedTrading false | production configuration check |
| Deployed Worker | GET /v1/market/{wrapped-sol-mint} | 200 | CoinGecko price, market cap, pools and attribution | live market intelligence |
| Deployed Worker | POST /v1/quotes/estimate | 200 | Jupiter output amount, route and quote-only disclosure | amount-specific exit context |
| Deployed Worker | GET /v1/wallet/{public-address} | 200 | Helius SOL balance, token count and observed slot | live wallet evidence |
| Deployed Worker | GET /v1/transactions/{public-signature} | 200 | confirmed status, fee, delta list and fairness disclosure | transaction reconciliation |

These checks prove live access, response shape and the read-only provider boundary. They do not prove a complete wallet history or a historical fair-execution benchmark. The authenticated lifecycle and unattended scheduler evidence are recorded separately.
