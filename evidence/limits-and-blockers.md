# Limits and blockers

- CoinGecko Analyst entitlement and exact per-route quota must be monitored in production; a successful token call does not prove every pool/OHLCV/holder endpoint is entitled.
- Production deployment is live on Cloudflare Worker + D1 and the public web app is live on Vercel. The Cron schedule is configured, but an unattended invocation remains unclaimed until its D1 write is observed.
- OpenAI model-specific structured output was verified with a bounded call. OpenAI usage limits remain an operational responsibility of the configured account.
- No user wallet was funded or asked for. A live wallet audit is only run against a public address/signature.
