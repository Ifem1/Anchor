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

### Raw production footage

Recorded from the deployed application at 1920×1080, 30 fps, without narration, music or overlays. The manifest is the source of truth for scene timing and evidence mode. Clips marked `controlled-replay-in-production-ui` are deliberately labeled replay and are not live market observations.

- [Timestamped scene manifest](../evidence/demo/raw-production-20261211T115605Z/scene-manifest.json)
- [Combined raw recording (160.57 seconds)](../evidence/demo/raw-production-20261211T115605Z/anchor-production-raw-combined.mp4)
- [01 — Landing and product introduction](../evidence/demo/raw-production-20261211T115605Z/01-landing-introduction.mp4)
- [02 — Wallet authentication](../evidence/demo/raw-production-20261211T115605Z/02-wallet-authentication.mp4)
- [03 — Real Solana wallet exploration](../evidence/demo/raw-production-20261211T115605Z/03-solana-wallet-exploration.mp4)
- [04 — CoinGecko market intelligence](../evidence/demo/raw-production-20261211T115605Z/04-coingecko-market-intelligence.mp4)
- [05 — Thesis, rule generation and approval](../evidence/demo/raw-production-20261211T115605Z/05-thesis-rule-approval.mp4)
- [06 — Monitoring and notifications (controlled replay)](../evidence/demo/raw-production-20261211T115605Z/06-monitoring-notifications-replay.mp4)
- [07 — Validated investigation evidence (controlled replay)](../evidence/demo/raw-production-20261211T115605Z/07-investigation-evidence-replay.mp4)
- [08 — Jupiter position-sized quote estimate](../evidence/demo/raw-production-20261211T115605Z/08-jupiter-position-sized-quote.mp4)
- [09 — Decision timeline](../evidence/demo/raw-production-20261211T115605Z/09-decision-timeline.mp4)
- [10 — Mobile experience](../evidence/demo/raw-production-20261211T115605Z/10-mobile-experience.mp4)

### Edited showcase cut

The raw capture is accompanied by a shorter, silent visual showcase inspired by the supplied reference style: bold narrative cards, faster proof-driven pacing and deliberate transitions between exposure, market intelligence, rule approval, investigation, quote-only exit review and the Decision Timeline. It uses only frames from the verified production capture; replay scenes remain explicitly labeled.

- [Polished Anchor showcase cut (77.9 seconds)](../evidence/demo/anchor-showcase-20261211/anchor-showcase-cut.mp4)
- [Showcase scene manifest](../evidence/demo/anchor-showcase-20261211/showcase-manifest.json)
- [Showcase build script](../scripts/build-showcase-demo.mjs)
- [ElevenLabs narrated showcase (87.87 seconds)](../evidence/demo/anchor-showcase-20261211/anchor-showcase-voiceover.mp4)
- [Narrated showcase manifest](../evidence/demo/anchor-showcase-20261211/voiceover-manifest.json)
- [Narration script](../evidence/demo/anchor-showcase-20261211/voiceover-script.txt)
- [Narrated showcase with original background music (87.87 seconds)](../evidence/demo/anchor-showcase-20261211/anchor-showcase-voiceover-music.mp4)
- [Music mix manifest](../evidence/demo/anchor-showcase-20261211/music-manifest.json)

The repository also contains an authenticated browser fixture that injects a cryptographic Ed25519 Wallet Standard-compatible provider in Chromium. It signs the real challenge message in both desktop and mobile viewports; it is a browser-level authentication test, not a claim that an extension or user-owned wallet was funded.

For judging, compare the labeled replay with a plain alert: an alert exposes only a threshold crossing, while Anchor preserves the approved rule, time-bounded baseline, exact CoinGecko pool identity, deterministic numeric facts, Solana exposure, uncertainty and a Jupiter quote-only review step. Controlled-live and replay evidence are labeled separately in the evidence JSON files.

The captured live wallet view uses a public mainnet fixture address. It is not presented as a user-owned wallet or as an investment recommendation.

## Final verification boundary

The redesigned Next.js experience is deployed to the public Vercel alias and its desktop/mobile public journey passes. The existing Worker/D1 rollout is tracked separately from the UI: migration `0005_evaluation_quote_provenance.sql` is applied remotely, Worker deployment `4a203936-7cc1-4430-8bd1-e1f597c8eafc` is live, and the authenticated lifecycle plus deployed contract gate pass. Live observations, controlled-live validation and deterministic replay remain explicitly distinct.
