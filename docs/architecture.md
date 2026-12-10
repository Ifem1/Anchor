# Architecture

Anchor has two deployable surfaces and one shared evidence model.

    Next.js/Vercel
      browser calls Anchor Worker API only
        public wallet and transaction reads → Helius/Solana mainnet
        market context → CoinGecko Analyst
        quote estimates → Jupiter Swap V2 /order only
        proposals/reports → OpenAI (bounded, server-side)
        private watches, observations, incidents → D1
                                     ↑
                        Cloudflare Cron scheduled()

## Trust boundaries

The browser never receives an upstream key. Public exploration is rate limited and has no access to private notes. Authenticated persistence is session-bound; the typed public address is not treated as proof of wallet ownership. The optional signed login flow binds a one-use challenge to an address and origin. A future Wallet Standard client can submit the signature; no transfer signature is accepted.

The Worker owns provider adapters, normalized observations, rule evaluation and incident writes. The LLM receives only minimal sanitized observations and an allowlisted tool contract. It cannot choose arbitrary URLs, access SQL, mutate rules, sign, broadcast or execute.

## Scheduled lifecycle

scheduled() acquires a short D1 lease, selects due active watches in a bounded batch, refreshes wallet state and CoinGecko observations once per shared mint/pool, evaluates immutable rule versions, merges an incident by deterministic key, and runs an investigation only for a new/reopened incident. Every attempt records timestamps and a degraded reason. The next run is due from the recorded schedule, not from a browser session.

## Evidence model

Each observation has a source, source timestamp, received timestamp, mint/network identity, exact raw units where relevant and a stable ID. Timeline events reference the original evidence IDs. CoinGecko claims carry attribution and source timestamp. Jupiter quote records are separate from CoinGecko reference values and are never described as settlement.

## Persistence

D1 stores users, sessions, watches, thesis notes, immutable rule versions, observations, quote snapshots, incidents, investigation runs, evidence links, timeline events and scheduler leases. The schema uses foreign keys, unique idempotency keys and text for base-unit integers.
