"use client";

import { useEffect, useMemo, useState } from "react";
import { Activity, ArrowUpRight, Bell, BookOpen, ChevronRight, CircleHelp, Eye, FileSearch, LayoutDashboard, Menu, RefreshCw, Search, ShieldCheck, SlidersHorizontal, Sparkles, WalletCards } from "lucide-react";

type WalletToken = { mint: string; rawAmount: string; decimals: number; uiAmount: number | null; tokenAccount: string };
type WalletData = { address: string; slot: number | null; sol: { amount: number; rawLamports: string }; tokens: WalletToken[]; market: MarketData[]; observedAt: string; disclosure: string };
type Pool = { id: string; name: string; liquidityUsd: number | null; volume24hUsd?: number | null; priceUsd?: number | null; observedAt: string; source: string };
type MarketData = { mint: string; token?: { name?: string; symbol?: string; priceUsd?: number | null; volume24hUsd?: number | null; marketCapUsd?: number | null }; pools?: Pool[]; coverage?: string; status?: string; observedAt?: string; attribution?: string };
type Quote = { inputAmountRaw: string; outputAmountRaw: string | null; status: "quoted" | "no-route" | "unavailable"; router: string | null; receivedAt: string; message: string | null };

const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8787";

const nav = [
  { label: "Today", icon: LayoutDashboard },
  { label: "Positions", icon: WalletCards },
  { label: "Investigations", icon: FileSearch },
  { label: "Timeline", icon: Activity },
  { label: "Settings", icon: SlidersHorizontal },
];

function short(value: string, start = 6, end = 5) {
  return value.length > start + end + 3 ? value.slice(0, start) + "…" + value.slice(-end) : value;
}

function fmtNumber(value: number | null | undefined, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "Unknown";
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(value);
}

function fmtUsd(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "Unknown";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: value < 1 ? 6 : 2 }).format(value);
}

function fmtTime(value?: string) {
  if (!value) return "Not observed";
  const time = new Date(value);
  return Number.isNaN(time.getTime()) ? "Unknown time" : time.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function tokenLabel(mint: string, wallet?: WalletData) {
  const market = wallet?.market.find((item) => item.mint === mint);
  return market?.token?.symbol || market?.token?.name || short(mint, 5, 3);
}

export default function Home() {
  const [active, setActive] = useState("Today");
  const [address, setAddress] = useState("");
  const [signature, setSignature] = useState("");
  const [wallet, setWallet] = useState<WalletData | null>(null);
  const [market, setMarket] = useState<MarketData | null>(null);
  const [quotes, setQuotes] = useState<Record<string, Quote | null>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showReplay, setShowReplay] = useState(false);

  const api = async (path: string, init?: RequestInit) => {
    const result = await fetch(apiUrl + path, { ...init, credentials: "include", headers: { "content-type": "application/json", ...(init?.headers || {}) } });
    const json = await result.json().catch(() => ({}));
    if (!result.ok) throw new Error(typeof json.error === "string" ? json.error : "The Anchor API is unavailable.");
    return json;
  };

  const loadWallet = async () => {
    setBusy("wallet");
    setError("");
    setNotice("");
    try {
      const data = await api("/v1/wallet/" + encodeURIComponent(address.trim()));
      setWallet(data);
      setMarket(null);
      setNotice("Live mainnet balance verified at slot " + (data.slot || "unknown") + ". Market context is sourced from CoinGecko.");
      setActive("Positions");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not read this address.");
    } finally {
      setBusy("");
    }
  };

  const loadMarket = async (mint: string) => {
    setBusy("market");
    setError("");
    try {
      const data = await api("/v1/market/" + encodeURIComponent(mint));
      setMarket(data);
      setNotice("CoinGecko market context refreshed for " + short(mint) + ".");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Market context unavailable.");
    } finally {
      setBusy("");
    }
  };

  const auditTransaction = async () => {
    setBusy("transaction");
    setError("");
    try {
      const data = await api("/v1/transactions/" + encodeURIComponent(signature.trim()));
      setNotice("Transaction audit: " + data.classification + ". Fairness remains " + data.fairness + ".");
      setActive("Timeline");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not audit this signature.");
    } finally {
      setBusy("");
    }
  };

  const loadQuote = async (token: WalletToken, fraction: number) => {
    const amount = (BigInt(token.rawAmount) * BigInt(fraction)) / 100n;
    if (amount <= 0n) return;
    const key = token.mint + ":" + fraction;
    setBusy(key);
    try {
      const data = await api("/v1/quotes/estimate", { method: "POST", body: JSON.stringify({ mint: token.mint, amountRaw: amount.toString() }) });
      setQuotes((current) => ({ ...current, [key]: data.quote }));
    } catch (cause) {
      setQuotes((current) => ({ ...current, [key]: { inputAmountRaw: amount.toString(), outputAmountRaw: null, status: "unavailable", router: null, receivedAt: new Date().toISOString(), message: cause instanceof Error ? cause.message : "Unavailable" } }));
    } finally {
      setBusy("");
    }
  };

  useEffect(() => {
    api("/v1/health").then((data) => {
      if (data.readOnly) setNotice("Read-only mode is enforced. Nothing in Anchor can move funds.");
    }).catch(() => setError("The Worker is not reachable yet. Public replay remains available."));
  }, []);

  const focusToken = wallet?.tokens[0] || null;
  const hasPosition = Boolean(wallet && wallet.tokens.length);
  const topAnswer = error ? "Monitoring needs attention" : hasPosition ? "One holding is ready for review" : "Bring one position into focus";
  const topCopy = error ? "Anchor preserved the last known state. Check the provider status and try again when the source is available." : hasPosition ? "Your wallet is readable on mainnet. Review the premise behind a position before looking at its route-specific exit estimate." : "Paste a public Solana address to see verified balances and CoinGecko market context without signing in.";
  const time = useMemo(() => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }), []);

  const navSelect = (label: string) => {
    setActive(label);
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark" aria-hidden="true" /><span className="brand-word">anchor</span></div>
        <div className="nav-section">Workspace</div>
        <nav className="nav-list" aria-label="Primary navigation">
          {nav.map((item) => {
            const Icon = item.icon;
            return <button className={"nav-button " + (active === item.label ? "active" : "")} key={item.label} onClick={() => navSelect(item.label)}><Icon size={16} strokeWidth={1.8} />{item.label}</button>;
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="privacy-card"><div className="small-caps"><ShieldCheck size={13} style={{ verticalAlign: "middle", marginRight: 5 }} /> read-only by design</div><p>No custody, no signing, no trading. Evidence stays attached to the decision.</p></div>
          <button className="nav-button"><CircleHelp size={16} strokeWidth={1.8} />How Anchor works</button>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <span className="status-pill"><span className="dot" /> providers monitored <span style={{ color: "#b2bcba" }}>·</span> {time} UTC</span>
          <Bell size={16} color="#879391" strokeWidth={1.8} aria-label="Notifications" />
          <div className="avatar" aria-label="Guest session">G</div>
          <button className="secondary-button" onClick={() => navSelect("Today")} aria-label="Open menu"><Menu size={15} /></button>
        </header>

        <div className="content">
          <section>
            <div className="eyebrow">Decision intelligence for long-tail positions</div>
            <h1 className="heading">Keep the reason.<br /><em>Watch what changes.</em></h1>
            <p className="subheading">Anchor follows one position from observed entry to changing conditions and a current exit lens — with every conclusion tied to evidence, time and source.</p>
            <div className="hero-grid">
              <div className="explorer-card">
                <div className="card-top"><div><div className="card-title">Start with a public wallet</div><div className="card-caption" style={{ marginTop: 5 }}>No wallet connection required. Read-only mainnet evidence.</div></div><Search size={18} color="#9ba5a5" /></div>
                <div className="input-row"><input className="text-input" value={address} onChange={(event) => setAddress(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") loadWallet(); }} placeholder="Paste a Solana address" aria-label="Solana public address" /><button className="primary-button" onClick={loadWallet} disabled={busy === "wallet"}>{busy === "wallet" ? "Reading…" : "Explore address"}</button></div>
                <div className="helper-row"><span>Public chain facts are not proof of ownership or cost basis.</span><button className="helper-link" onClick={() => { setActive("Timeline"); document.getElementById("transaction-audit")?.scrollIntoView({ behavior: "smooth" }); }}>Have a swap signature? <ArrowUpRight size={11} style={{ verticalAlign: "middle" }} /></button></div>
              </div>
              <div className="replay-card">
                <span className="replay-tag">labeled replay</span>
                <div className="replay-title">See the full decision chain in 90 seconds.</div>
                <p>Walk a deterministic incident from approved thesis to evidence report. No funding or browser session required.</p>
                <button className="replay-button" onClick={() => { setShowReplay(true); setActive("Investigations"); setNotice("Replay is labeled and deterministic. It is not a live Cron result."); }}>Open sample investigation <ChevronRight size={12} style={{ verticalAlign: "middle" }} /></button>
              </div>
            </div>
          </section>

          {error && <div className="error-alert" style={{ marginTop: 18 }} role="alert">{error}</div>}
          {notice && !error && <div className="alert" style={{ marginTop: 18 }} role="status"><Sparkles size={13} style={{ verticalAlign: "middle", marginRight: 6 }} />{notice}</div>}

          <div className="flow" aria-label="Anchor decision lifecycle">
            {["Entry facts", "Your thesis", "Agent evidence", "Exit lens"].map((label, index) => <div className="flow-step" key={label}><div className="flow-number">{String(index + 1).padStart(2, "0")}</div><div className="flow-label">{label}</div></div>)}
          </div>

          {showReplay && (
            <section className="section replay-detail" aria-label="Labeled investigation replay">
              <div className="section-header"><div><div className="eyebrow">Labeled replay · deterministic fixture</div><h2>From thesis breach to evidence-bound review</h2></div><button className="secondary-button" onClick={() => setShowReplay(false)}>close</button></div>
              <div className="replay-grid">
                <div className="replay-steps">
                  <div className="replay-step"><div className="replay-step-index">01</div><div><div className="small-caps">Approved thesis</div><strong>Pool liquidity should not fall more than 25% in 24h.</strong><p>Metric: selected pool liquidity · missing evidence stays UNKNOWN.</p></div></div>
                  <div className="replay-step"><div className="replay-step-index">02</div><div><div className="small-caps">Observed change</div><strong>$1,000 → $720 · 28% below baseline</strong><p><span className="evidence-pill">obs_baseline</span><span className="evidence-pill">obs_current</span></p></div></div>
                  <div className="replay-step"><div className="replay-step-index">03</div><div><div className="small-caps">Bounded agent conclusion</div><strong>Supported breach; cause remains unknown.</strong><p>The report cites both observation IDs and refuses to invent a reason, actor or wallet impact.</p></div></div>
                  <div className="replay-step"><div className="replay-step-index">04</div><div><div className="small-caps">Exit lens</div><strong>Refresh a size-aware Jupiter quote.</strong><p>A quote is an estimate only. No transaction is built, signed or broadcast.</p></div></div>
                </div>
                <div className="replay-report"><div className="small-caps">Why this beats an alert</div><div className="replay-report-title">A threshold tells you “below.” Anchor preserves why it matters.</div><ul><li>It compares the approved thesis with a time-bounded baseline.</li><li>It attaches every numeric claim to evidence IDs.</li><li>It separates supported deterioration from unknown causality.</li><li>It hands the review a quote-only next step, not a trade.</li></ul><div className="replay-disclosure">Replay data is not a mainnet observation and is never presented as one.</div></div>
              </div>
            </section>
          )}

          <section className="section">
            <div className="section-header"><div><div className="eyebrow">Your command center</div><h2>Today, at a glance</h2></div><p>Last successful observation: {wallet ? fmtTime(wallet.observedAt) : "not started"}</p></div>
            <div className="metric-strip">
              <div className="metric"><div className="metric-label">Tracked positions</div><div className="metric-value">{wallet?.tokens.length || "—"}</div><div className="metric-meta">{wallet ? "from verified balance" : "explore a wallet to begin"}</div></div>
              <div className="metric"><div className="metric-label">Conditions monitored</div><div className="metric-value">—</div><div className="metric-meta">approval required</div></div>
              <div className="metric"><div className="metric-label">Open investigations</div><div className="metric-value">—</div><div className="metric-meta">no private session</div></div>
              <div className="metric"><div className="metric-label">Data mode</div><div className="metric-value" style={{ fontSize: 18 }}>Live + honest</div><div className="metric-meta">unknown stays unknown</div></div>
            </div>
          </section>

          <section className="section workspace-grid">
            <div className="panel answer-panel">
              <div className="answer-kicker"><Eye size={13} style={{ verticalAlign: "middle", marginRight: 5 }} /> the answer before the analytics</div>
              <div className="answer-heading">{topAnswer}</div>
              <div className="answer-copy">{topCopy}</div>
              <div className="answer-actions"><button className="dark-button" onClick={() => focusToken ? loadMarket(focusToken.mint) : document.querySelector<HTMLInputElement>(".text-input")?.focus()}>{focusToken ? "Review market evidence" : "Explore a wallet"} <ArrowUpRight size={12} style={{ verticalAlign: "middle" }} /></button><button className="ghost-button" onClick={() => setNotice("No safety badge: incomplete evidence is always shown as unknown.")}>Why no safety score?</button></div>
            </div>
            <div className="panel timeline-panel">
              <div className="card-top"><div><div className="eyebrow">Decision timeline</div><div className="card-title" style={{ marginTop: 6 }}>{hasPosition ? tokenLabel(focusToken?.mint || "", wallet || undefined) : "One position, one story"}</div></div><BookOpen size={17} color="#8b9994" /></div>
              <div className="timeline-line">
                <div className="timeline-item"><div className="timeline-time">now · {hasPosition ? "live" : "waiting"}</div><div className="timeline-text">{hasPosition ? "Verified balance observed on mainnet" : "Entry evidence appears here"}</div><div className="timeline-detail">{hasPosition ? fmtNumber(focusToken?.uiAmount, 4) + " units · slot " + (wallet?.slot || "unknown") : "Explore a public address or audit a supported signature."}</div></div>
                <div className="timeline-item pending"><div className="timeline-time">next · approval-bound</div><div className="timeline-text">Your reason becomes a reviewable rule</div><div className="timeline-detail">Metric, pool, lookback and threshold are shown before activation.</div></div>
                <div className="timeline-item pending"><div className="timeline-time">later · scheduled</div><div className="timeline-text">Agent checks what changed</div><div className="timeline-detail">CoinGecko evidence first; OpenAI explains only what it can cite.</div></div>
              </div>
            </div>
          </section>

          {hasPosition && (
            <section className="section">
              <div className="section-header"><div><div className="eyebrow">Live mainnet observation</div><h2>Positions in focus</h2></div><button className="secondary-button" onClick={loadWallet} disabled={busy === "wallet"}><RefreshCw size={13} style={{ verticalAlign: "middle", marginRight: 5 }} /> refresh</button></div>
              <div className="positions-grid">
                {wallet?.tokens.slice(0, 4).map((token) => {
                  const itemMarket = wallet.market.find((item) => item.mint === token.mint);
                  const firstPool = itemMarket?.pools?.[0];
                  return <div className="position-card" key={token.mint}>
                    <div className="position-head"><div className="token-id"><div className="token-orb">{(itemMarket?.token?.symbol || "A").slice(0, 1).toUpperCase()}</div><div><div className="token-name">{itemMarket?.token?.name || "Observed token"}</div><div className="token-mint" title={token.mint}>{short(token.mint, 8, 6)}</div></div></div><span className="state-badge unknown">unknown</span></div>
                    <div className="position-mid"><div><div className="mini-label">Observed units</div><div className="mini-value">{fmtNumber(token.uiAmount, 4)}</div></div><div><div className="mini-label">Reference price</div><div className="mini-value">{fmtUsd(itemMarket?.token?.priceUsd)}</div></div><div><div className="mini-label">Top pool liquidity</div><div className="mini-value">{fmtUsd(firstPool?.liquidityUsd)}</div></div><div><div className="mini-label">Market source</div><div className="mini-value">CoinGecko</div></div></div>
                    <div className="position-footer"><span>Snapshot {fmtTime(itemMarket?.observedAt || wallet.observedAt)}</span><button className="position-link" onClick={() => loadMarket(token.mint)}>Open evidence <ArrowUpRight size={11} style={{ verticalAlign: "middle" }} /></button></div>
                    <div className="quote-list"><div className="small-caps">Exit lens · Jupiter quote-only</div>{[25, 50, 100].map((fraction) => { const key = token.mint + ":" + fraction; const quote = quotes[key]; return <div className="quote-row" key={key}><span>{fraction}% of verified units</span>{quote?.outputAmountRaw ? <strong>{fmtNumber(Number(quote.outputAmountRaw) / 1e6, 4)} USDC</strong> : quote ? <strong style={{ color: "#a95542" }}>Unknown route</strong> : <button className="position-link" onClick={() => loadQuote(token, fraction)} disabled={busy === key}>{busy === key ? "checking…" : "check quote"}</button>}</div>; })}</div>
                  </div>;
                })}
              </div>
            </section>
          )}

          {market && (
            <section className="section">
              <div className="section-header"><div><div className="eyebrow">CoinGecko market intelligence</div><h2>{market.token?.name || "Token"} <span style={{ color: "#a1acad", fontSize: 13, fontWeight: 600 }}>{market.token?.symbol ? "(" + market.token.symbol + ")" : ""}</span></h2></div><button className="secondary-button" onClick={() => setMarket(null)}>close</button></div>
              <div className="panel"><div className="market-grid"><div className="market-cell"><div className="small-caps">Reference price</div><strong>{fmtUsd(market.token?.priceUsd)}</strong></div><div className="market-cell"><div className="small-caps">24h activity</div><strong>{fmtUsd(market.token?.volume24hUsd)}</strong></div><div className="market-cell"><div className="small-caps">Top pools covered</div><strong>{market.pools?.length || 0}</strong></div><div className="market-cell"><div className="small-caps">Observed at</div><strong>{fmtTime(market.observedAt)}</strong></div></div><p className="card-caption" style={{ marginTop: 14 }}>{market.coverage} <br />{market.attribution || "Market data by CoinGecko"}. Pool liquidity is analytical context, not an executable quote.</p></div>
            </section>
          )}

          <section className="section" id="transaction-audit">
            <div className="section-header"><div><div className="eyebrow">Reconcile, cautiously</div><h2>Audit a swap signature</h2></div><p>Tier C is still useful when a saved quote is missing.</p></div>
            <div className="panel"><div className="card-caption">A confirmed signature proves execution, not fair execution. Anchor will show token deltas, status, fee and a confidence tier without inventing a historical quote.</div><div className="input-row" style={{ marginTop: 17 }}><input className="text-input" value={signature} onChange={(event) => setSignature(event.target.value)} placeholder="Paste a confirmed Solana signature" aria-label="Solana transaction signature" /><button className="secondary-button" onClick={auditTransaction} disabled={busy === "transaction"}>{busy === "transaction" ? "Auditing…" : "Audit signature"}</button></div></div>
          </section>

          <p className="footer-note">Anchor is informational, not financial advice. No quote guarantees a future fill. No route is not zero value. CoinGecko is the market-intelligence source; Solana/Helius is the chain evidence source; Jupiter estimates route-specific output. Data can be stale or incomplete.</p>
        </div>

        <nav className="mobile-nav" aria-label="Mobile navigation">{nav.slice(0, 4).map((item) => { const Icon = item.icon; return <button key={item.label} className={active === item.label ? "active" : ""} onClick={() => navSelect(item.label)}><Icon size={17} /><span>{item.label}</span></button>; })}</nav>
      </main>
    </div>
  );
}
