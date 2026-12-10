# Submission demo

## Public links

- Web app: https://anchor-solana-agent.vercel.app
- API health: https://anchor-api.anchor-lifecycle.workers.dev/v1/health
- Repository: https://github.com/Ifem1/Anchor

## Three-minute path

1. Open the web app and select **Open sample investigation**. This is a clearly labeled deterministic replay, not a live market claim. It shows an approved liquidity thesis, cited baseline/current observations, a bounded conclusion, uncertainty about causality and a quote-only next step.
2. Paste a public Solana address and select **Explore address**. The live path reads Helius/Solana mainnet evidence and attaches CoinGecko context where the source covers the mint. Unknown values stay unknown.
3. Select **Audit signature** with a confirmed public signature. The result is transaction evidence and token deltas; it does not claim fair execution without a saved contemporaneous quote.
4. On a token card, use **check quote**. Jupiter output is labeled as an amount-specific estimate only; Anchor never constructs or broadcasts a transaction.
5. Connect a Wallet Standard-compatible wallet with a message signature only, save a thesis, inspect the exact CoinGecko pool rule draft, approve it, and use the private timeline to pause/resume, export or delete the watch. The production smoke covers this flow without funding a wallet.

The refined console makes the defining difference visible immediately: the Financial signal card separates scheduler execution from the MET/BREACHED/UNKNOWN evaluation, then shows the historical baseline, current measurement, coverage and observation references. Investigation cards expose the validated/fallback mode, bounded tool count, claims and evidence references. Quote rows show the wallet binding, raw-amount provenance and expiry state.

## Captured artifacts

- [Desktop home](../evidence/screenshots/anchor-home-desktop.png)
- [Mobile home](../evidence/screenshots/anchor-home-mobile.png)
- [Desktop live wallet](../evidence/screenshots/anchor-live-wallet-desktop.png)
- [Desktop investigation replay](../evidence/screenshots/anchor-replay-desktop.png)
- [Demo video](../evidence/demo/anchor-demo.webm)
- [Production verification](../evidence/production-verification.json)
- [Unattended Cron/D1 evidence](../evidence/scheduler-run.json)
- [Alert comparison](../evidence/comparison.json)

The repository also contains an authenticated browser fixture that injects a cryptographic Ed25519 Wallet Standard-compatible provider in Chromium. It signs the real challenge message in both desktop and mobile viewports; it is a browser-level authentication test, not a claim that an extension or user-owned wallet was funded.

For judging, compare the labeled replay with a plain alert: an alert exposes only a threshold crossing, while Anchor preserves the approved rule, time-bounded baseline, exact CoinGecko pool identity, deterministic numeric facts, Solana exposure, uncertainty and a Jupiter quote-only review step. Controlled-live and replay evidence are labeled separately in the evidence JSON files.

The captured live wallet view uses a public mainnet fixture address. It is not presented as a user-owned wallet or as an investment recommendation.

## Final verification boundary

The redesigned Next.js experience is deployed to the public Vercel alias and its desktop/mobile public journey passes. The additive Worker/D1 rollout is intentionally tracked separately in `evidence/final-ui-verification.json`: until the Cloudflare control plane accepts the Worker upload and migration `0005_evaluation_quote_provenance.sql`, the new persisted-evaluation and quote-provenance fields must be treated as code/local-test evidence rather than a live production claim. This distinction is deliberate; the submission is not called complete while the backend rollout is pending.
