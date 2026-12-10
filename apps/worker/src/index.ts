import { SOL_MINT, USDC_MINT, type NormalizedWalletToken } from "@anchor/adapters";
import { deterministicReport, investigationSystemPrompt, validateInvestigation } from "@anchor/agent";
import { evaluateRule, plainRule } from "@anchor/engine";
import { RuleSchema, type Observation, type Quote, type Report, type Rule } from "@anchor/schemas";

const APP_VERSION = "0.1.0";
const NETWORK = "mainnet-beta";
const JSON_LIMIT = 64_000;

type JsonRecord = Record<string, unknown>;
type RequestContext = { request: Request; env: Env; ctx: ExecutionContext };

function nowIso(): string {
  return new Date().toISOString();
}

function id(prefix: string): string {
  return prefix + "_" + crypto.randomUUID().replaceAll("-", "");
}

function origins(env: Env): Set<string> {
  return new Set((env.ALLOWED_ORIGINS || "http://localhost:3000").split(",").map((item) => item.trim()).filter(Boolean));
}

function response(data: unknown, status = 200, origin?: string, extra: HeadersInit = {}): Response {
  const headers = new Headers({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra });
  if (origin) {
    headers.set("access-control-allow-origin", origin);
    headers.set("access-control-allow-credentials", "true");
    headers.set("vary", "Origin");
  }
  return new Response(JSON.stringify(data), { status, headers });
}

function error(message: string, status = 400, origin?: string, details?: unknown): Response {
  return response({ error: message, details }, status, origin);
}

async function bodyJson(request: Request): Promise<JsonRecord> {
  const contentLength = Number(request.headers.get("content-length") || "0");
  if (contentLength > JSON_LIMIT) throw new Error("Request body too large");
  const text = await request.text();
  if (text.length > JSON_LIMIT) throw new Error("Request body too large");
  const parsed: unknown = text ? JSON.parse(text) : {};
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Expected a JSON object");
  return parsed as JsonRecord;
}

function base58Decode(value: string): Uint8Array {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const bytes = [0];
  for (const char of value) {
    const carryStart = alphabet.indexOf(char);
    if (carryStart < 0) throw new Error("Invalid base58");
    let carry = carryStart;
    for (let i = 0; i < bytes.length; i++) {
      const next = bytes[i] * 58 + carry;
      bytes[i] = next & 255;
      carry = next >> 8;
    }
    while (carry) {
      bytes.push(carry & 255);
      carry >>= 8;
    }
  }
  for (let i = 0; value[i] === "1"; i++) bytes.push(0);
  return new Uint8Array(bytes.reverse());
}

function asArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

function validAddress(address: unknown): address is string {
  return typeof address === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address);
}

function validMint(mint: unknown): mint is string {
  return validAddress(mint);
}

function getCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie") || "";
  const match = header.split(";").map((item) => item.trim()).find((item) => item.startsWith(name + "="));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : null;
}

function sessionCookie(value: string, secure: boolean): string {
  return "anchor_session=" + encodeURIComponent(value) + "; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800" + (secure ? "; Secure" : "");
}

async function sessionUser(request: Request, env: Env): Promise<{ userId: string; address: string } | null> {
  const token = getCookie(request, "anchor_session");
  if (!token) return null;
  const row = await env.DB.prepare(
    "SELECT s.user_id as user_id, s.address as address FROM wallet_sessions s WHERE s.id = ?1 AND s.revoked_at IS NULL AND s.expires_at > ?2"
  ).bind(token, nowIso()).first<{ user_id: string; address: string }>();
  return row ? { userId: row.user_id, address: row.address } : null;
}

async function rpc<T>(env: Env, method: string, params: unknown[]): Promise<T> {
  const allowed = new Set(["getVersion", "getBalance", "getTokenAccountsByOwner", "getParsedAccountInfo", "getTransaction", "getSignaturesForAddress"]);
  if (!allowed.has(method)) throw new Error("RPC method is not allowlisted");
  const endpoint = env.MAINNET_RPC_URL || "https://mainnet.helius-rpc.com/?api-key=" + env.HELIUS_API_KEY;
  const result = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: crypto.randomUUID(), method, params }),
    signal: AbortSignal.timeout(15_000),
  });
  const json = await result.json() as { result?: T; error?: { message?: string } };
  if (!result.ok || json.error) throw new Error("Solana RPC " + result.status + ": " + (json.error?.message || "request failed"));
  return json.result as T;
}

async function coinGecko(env: Env, path: string): Promise<JsonRecord> {
  const base = (env.COINGECKO_BASE_URL || "https://pro-api.coingecko.com/api/v3").replace(/\/$/, "");
  const result = await fetch(base + path, {
    headers: { accept: "application/json", "x-cg-pro-api-key": env.COINGECKO_PRO_API_KEY },
    signal: AbortSignal.timeout(15_000),
  });
  const json = await result.json() as unknown;
  if (!result.ok) throw new Error("CoinGecko " + result.status);
  if (!json || typeof json !== "object") throw new Error("CoinGecko returned invalid JSON");
  return json as JsonRecord;
}

function cgAttributes(json: JsonRecord): JsonRecord {
  const data = json.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return {};
  const attributes = (data as JsonRecord).attributes;
  return attributes && typeof attributes === "object" && !Array.isArray(attributes) ? attributes as JsonRecord : {};
}

function cgId(json: JsonRecord): string | null {
  const data = json.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const value = (data as JsonRecord).id;
  return typeof value === "string" ? value : null;
}

function numeric(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value.replaceAll(",", "")) : NaN;
  return Number.isFinite(n) ? n : null;
}

function findPoolIds(json: JsonRecord): string[] {
  const data = json.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return [];
  const relationships = (data as JsonRecord).relationships;
  if (!relationships || typeof relationships !== "object" || Array.isArray(relationships)) return [];
  const topPools = (relationships as JsonRecord).top_pools;
  if (!topPools || typeof topPools !== "object" || Array.isArray(topPools)) return [];
  const entries = (topPools as JsonRecord).data;
  if (!Array.isArray(entries)) return [];
  return entries.map((item) => item && typeof item === "object" && typeof (item as JsonRecord).id === "string" ? (item as JsonRecord).id as string : null).filter((item): item is string => Boolean(item)).slice(0, 3);
}

async function marketSummary(env: Env, mint: string): Promise<JsonRecord> {
  const token = await coinGecko(env, "/onchain/networks/solana/tokens/" + encodeURIComponent(mint));
  const tokenAttrs = cgAttributes(token);
  const poolIds = findPoolIds(token);
  const pools: JsonRecord[] = [];
  for (const poolId of poolIds.slice(0, 3)) {
    try {
      const endpointPoolId = poolId.replace(/^solana_/, "");
      const pool = await coinGecko(env, "/onchain/networks/solana/pools/" + encodeURIComponent(endpointPoolId));
      const attrs = cgAttributes(pool);
      pools.push({
        id: poolId,
        name: attrs.name || attrs.pool_name || poolId,
        liquidityUsd: numeric(attrs.reserve_in_usd ?? attrs.reserve_usd ?? attrs.liquidity_usd),
        volume24hUsd: numeric(attrs.volume_usd?.toString().includes("24") ? attrs.volume_usd : attrs.volume_usd_24h),
        priceUsd: numeric(attrs.base_token_price_usd ?? attrs.price_usd),
        observedAt: nowIso(),
        source: "CoinGecko Onchain",
      });
    } catch (poolError) {
      pools.push({ id: poolId, name: poolId, liquidityUsd: null, observedAt: nowIso(), source: "CoinGecko Onchain", error: poolError instanceof Error ? poolError.message : "unavailable" });
    }
  }
  return {
    mint,
    network: NETWORK,
    source: "CoinGecko Analyst",
    attribution: "Market data by CoinGecko",
    observedAt: nowIso(),
    token: {
      id: cgId(token),
      name: tokenAttrs.name || tokenAttrs.symbol || mint.slice(0, 6),
      symbol: tokenAttrs.symbol || null,
      priceUsd: numeric(tokenAttrs.price_usd),
      volume24hUsd: numeric(tokenAttrs.volume_usd_24h ?? tokenAttrs.volume_usd),
      marketCapUsd: numeric(tokenAttrs.market_cap_usd),
    },
    pools,
    coverage: pools.length ? "Top pools returned by the entitled endpoint; this is not total market liquidity." : "Pool coverage unavailable.",
  };
}

function normalizeTokens(owner: string, value: unknown): NormalizedWalletToken[] {
  if (!value || typeof value !== "object" || !Array.isArray((value as JsonRecord).value)) return [];
  return ((value as JsonRecord).value as unknown[]).flatMap((item): NormalizedWalletToken[] => {
    if (!item || typeof item !== "object") return [];
    const record = item as JsonRecord;
    const account = record.account;
    const pubkey = typeof record.pubkey === "string" ? record.pubkey : "";
    if (!account || typeof account !== "object") return [];
    const data = (account as JsonRecord).data;
    if (!data || typeof data !== "object") return [];
    const parsed = (data as JsonRecord).parsed;
    const program = (data as JsonRecord).program;
    if (!parsed || typeof parsed !== "object") return [];
    const info = (parsed as JsonRecord).info;
    if (!info || typeof info !== "object") return [];
    const tokenAmount = (info as JsonRecord).tokenAmount;
    if (!tokenAmount || typeof tokenAmount !== "object") return [];
    const rawAmount = typeof (tokenAmount as JsonRecord).amount === "string" ? (tokenAmount as JsonRecord).amount as string : null;
    const mint = typeof (info as JsonRecord).mint === "string" ? (info as JsonRecord).mint as string : null;
    const decimals = numeric((tokenAmount as JsonRecord).decimals);
    const uiAmount = numeric((tokenAmount as JsonRecord).uiAmount);
    if (!rawAmount || !mint || decimals === null || rawAmount === "0") return [];
    return [{ mint, rawAmount, decimals, uiAmount, tokenAccount: pubkey, owner, tokenProgram: typeof program === "string" ? program : "unknown" }];
  }).slice(0, 100);
}

async function walletSnapshot(env: Env, address: string): Promise<JsonRecord> {
  const [balance, tokens] = await Promise.all([
    rpc<{ value: number; context?: { slot: number } }>(env, "getBalance", [address, { commitment: "confirmed" }]),
    rpc<unknown>(env, "getTokenAccountsByOwner", [address, { programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" }, { encoding: "jsonParsed", commitment: "confirmed" }]),
  ]);
  const normalized = normalizeTokens(address, tokens);
  return {
    address,
    network: NETWORK,
    observedAt: nowIso(),
    slot: balance.context?.slot ?? null,
    sol: { rawLamports: String(balance.value), amount: balance.value / 1e9, decimals: 9 },
    tokens: normalized,
    history: { completeness: "recent balance snapshot; full transaction history is not assumed" },
    source: "Helius Solana mainnet RPC",
  };
}

type TokenBalance = { mint: string; owner?: string; amount: string; decimals: number };

function tokenBalances(value: unknown): TokenBalance[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): TokenBalance[] => {
    if (!item || typeof item !== "object") return [];
    const x = item as JsonRecord;
    const mint = typeof x.mint === "string" ? x.mint : null;
    const owner = typeof x.owner === "string" ? x.owner : undefined;
    const ui = x.uiTokenAmount;
    if (!mint || !ui || typeof ui !== "object") return [];
    const amount = typeof (ui as JsonRecord).amount === "string" ? (ui as JsonRecord).amount as string : null;
    const decimals = numeric((ui as JsonRecord).decimals);
    if (!amount || decimals === null) return [];
    return [{ mint, owner, amount, decimals }];
  });
}

async function transactionAudit(env: Env, signature: string): Promise<JsonRecord> {
  if (!/^[1-9A-HJ-NP-Za-km-z]{80,100}$/.test(signature)) throw new Error("Signature format is not valid");
  const transaction = await rpc<JsonRecord | null>(env, "getTransaction", [signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]);
  if (!transaction) return { signature, network: NETWORK, status: "not-found", classification: "missing history", source: "Helius Solana mainnet RPC" };
  const meta = transaction.meta;
  const pre = meta && typeof meta === "object" ? tokenBalances((meta as JsonRecord).preTokenBalances) : [];
  const post = meta && typeof meta === "object" ? tokenBalances((meta as JsonRecord).postTokenBalances) : [];
  const mints = new Set(pre.concat(post).map((item) => item.mint));
  const deltas = [...mints].map((mint) => {
    const before = pre.filter((item) => item.mint === mint).reduce((sum, item) => sum + BigInt(item.amount), 0n);
    const after = post.filter((item) => item.mint === mint).reduce((sum, item) => sum + BigInt(item.amount), 0n);
    const decimals = post.find((item) => item.mint === mint)?.decimals ?? pre.find((item) => item.mint === mint)?.decimals ?? 0;
    return { mint, beforeRaw: before.toString(), afterRaw: after.toString(), deltaRaw: (after - before).toString(), decimals };
  });
  const positives = deltas.filter((item) => BigInt(item.deltaRaw) > 0n);
  const negatives = deltas.filter((item) => BigInt(item.deltaRaw) < 0n);
  const err = meta && typeof meta === "object" ? (meta as JsonRecord).err : null;
  const classification = err ? "ambiguous" : positives.length && negatives.length ? "supported swap" : positives.length ? "transfer received" : "ambiguous";
  return {
    signature,
    network: NETWORK,
    status: err ? "failed" : "confirmed",
    slot: transaction.slot ?? null,
    blockTime: transaction.blockTime ? new Date(Number(transaction.blockTime) * 1000).toISOString() : null,
    feeLamports: meta && typeof meta === "object" && typeof (meta as JsonRecord).fee === "number" ? (meta as JsonRecord).fee : null,
    classification,
    deltas,
    confidence: err ? "low" : positives.length && negatives.length ? "medium" : "low",
    fairness: "unverified without a saved contemporaneous quote",
    source: "Helius Solana mainnet RPC",
  };
}

function quoteFromJson(inputMint: string, amount: string, json: JsonRecord, receivedAt: string): Quote {
  const out = typeof json.outAmount === "string" ? json.outAmount : null;
  const router = typeof json.router === "string" ? json.router : null;
  return {
    id: id("quote"),
    inputMint,
    outputMint: USDC_MINT,
    inputAmountRaw: amount,
    outputAmountRaw: out,
    outputDecimals: 6,
    receivedAt,
    router,
    priceImpactPct: typeof json.priceImpactPct === "string" ? json.priceImpactPct : null,
    routePlan: Array.isArray(json.routePlan) ? json.routePlan : null,
    status: out ? "quoted" : "no-route",
    message: out ? "Quote-only estimate; no transaction was built or submitted." : "No supported route was returned; exit value is unknown.",
  };
}

async function jupiterQuote(env: Env, inputMint: string, amount: string): Promise<Quote> {
  const receivedAt = nowIso();
  const base = (env.JUPITER_BASE_URL || "https://api.jup.ag/swap/v2").replace(/\/$/, "");
  const url = base + "/order?inputMint=" + encodeURIComponent(inputMint) + "&outputMint=" + encodeURIComponent(USDC_MINT) + "&amount=" + encodeURIComponent(amount);
  const headers: HeadersInit = { accept: "application/json" };
  if (env.JUPITER_API_KEY) headers["x-api-key"] = env.JUPITER_API_KEY;
  const result = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
  const json = await result.json() as unknown;
  if (result.status === 404 || result.status === 400) return { id: id("quote"), inputMint, outputMint: USDC_MINT, inputAmountRaw: amount, outputAmountRaw: null, outputDecimals: 6, receivedAt, router: null, priceImpactPct: null, routePlan: null, status: "no-route", message: "No supported route was returned; exit value is unknown." };
  if (!result.ok || !json || typeof json !== "object") throw new Error("Jupiter " + result.status);
  return quoteFromJson(inputMint, amount, json as JsonRecord, receivedAt);
}

async function openAiJson(env: Env, system: string, user: string): Promise<JsonRecord> {
  const result = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer " + env.OPENAI_API_KEY },
    body: JSON.stringify({
      model: env.LLM_MODEL || "gpt-4o-mini",
      temperature: 0,
      max_tokens: 900,
      response_format: { type: "json_object" },
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const json = await result.json() as JsonRecord;
  if (!result.ok) throw new Error("OpenAI " + result.status);
  const choices = json.choices;
  if (!Array.isArray(choices) || !choices[0] || typeof choices[0] !== "object") throw new Error("OpenAI returned no choices");
  const message = (choices[0] as JsonRecord).message;
  const content = message && typeof message === "object" ? (message as JsonRecord).content : null;
  if (typeof content !== "string") throw new Error("OpenAI returned no JSON content");
  const parsed: unknown = JSON.parse(content);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("OpenAI output was not an object");
  return parsed as JsonRecord;
}

function isSameOrigin(request: Request, env: Env): boolean {
  const origin = request.headers.get("origin");
  return !origin || origins(env).has(origin);
}

async function addTimeline(env: Env, positionId: string, eventType: string, summary: string, evidenceIds: string[], payload: unknown): Promise<void> {
  await env.DB.prepare("INSERT INTO timeline_events (id, position_id, event_type, occurred_at, summary, evidence_ids_json, payload_json) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
    .bind(id("event"), positionId, eventType, nowIso(), summary, JSON.stringify(evidenceIds), JSON.stringify(payload)).run();
}

async function health(env: Env): Promise<JsonRecord> {
  const configured = {
    coingecko: Boolean(env.COINGECKO_PRO_API_KEY),
    helius: Boolean(env.HELIUS_API_KEY || env.MAINNET_RPC_URL),
    jupiter: Boolean(env.JUPITER_API_KEY),
    openai: Boolean(env.OPENAI_API_KEY),
    database: Boolean(env.DB),
  };
  return { service: "anchor-api", version: APP_VERSION, network: NETWORK, readOnly: true, quoteOnly: true, automatedTrading: false, configured, analystAccessSunset: "2026-12-31", checkedAt: nowIso() };
}

async function handleChallenge({ request, env }: RequestContext, origin?: string): Promise<Response> {
  const body = await bodyJson(request);
  const address = body.address;
  if (!validAddress(address)) return error("Enter a valid Solana public address.", 422, origin);
  const challengeId = id("challenge");
  const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
  const message = "Anchor read-only login\nAddress: " + address + "\nChallenge: " + challengeId + "\nOrigin: " + (request.headers.get("origin") || env.APP_URL || "anchor");
  await env.DB.prepare("INSERT INTO auth_challenges (id, address, origin, message, expires_at) VALUES (?1, ?2, ?3, ?4, ?5)")
    .bind(challengeId, address, request.headers.get("origin") || env.APP_URL || "anchor", message, expiresAt).run();
  return response({ challengeId, address, message, expiresAt, purpose: "session authentication only; never a transfer approval" }, 200, origin);
}

async function handleVerify({ request, env }: RequestContext, origin?: string): Promise<Response> {
  const body = await bodyJson(request);
  const challengeId = typeof body.challengeId === "string" ? body.challengeId : "";
  const address = body.address;
  const signature = typeof body.signature === "string" ? body.signature : "";
  if (!challengeId || !validAddress(address) || !signature) return error("Challenge, address and signature are required.", 422, origin);
  const challenge = await env.DB.prepare("SELECT id, address, origin, message, expires_at, used_at FROM auth_challenges WHERE id = ?1").bind(challengeId).first<{ id: string; address: string; origin: string; message: string; expires_at: string; used_at: string | null }>();
  if (!challenge || challenge.used_at || challenge.address !== address || Date.parse(challenge.expires_at) <= Date.now()) return error("Challenge is invalid, expired or already used.", 401, origin);
  try {
    const key = await crypto.subtle.importKey("raw", asArrayBuffer(base58Decode(address)), { name: "Ed25519" }, false, ["verify"]);
    const verified = await crypto.subtle.verify("Ed25519", key, asArrayBuffer(base58Decode(signature)), asArrayBuffer(new TextEncoder().encode(challenge.message)));
    if (!verified) return error("Signature did not verify the challenge.", 401, origin);
  } catch {
    return error("Wallet signature verification is unavailable for this address or signature.", 400, origin);
  }
  const userId = id("user");
  const sessionId = id("session");
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare("UPDATE auth_challenges SET used_at = ?1 WHERE id = ?2").bind(now, challengeId),
    env.DB.prepare("INSERT INTO users (id, wallet_address, created_at, updated_at) VALUES (?1, ?2, ?3, ?3) ON CONFLICT(wallet_address) DO UPDATE SET updated_at = excluded.updated_at").bind(userId, address, now),
  ]);
  const user = await env.DB.prepare("SELECT id FROM users WHERE wallet_address = ?1").bind(address).first<{ id: string }>();
  if (!user) return error("Could not create session.", 500, origin);
  await env.DB.prepare("INSERT INTO wallet_sessions (id, user_id, address, expires_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5)").bind(sessionId, user.id, address, new Date(Date.now() + 7 * 86400_000).toISOString(), now).run();
  const secure = (env.APP_URL || "").startsWith("https://");
  return response({ authenticated: true, address, expiresAt: new Date(Date.now() + 7 * 86400_000).toISOString() }, 200, origin, { "set-cookie": sessionCookie(sessionId, secure) });
}

async function proposeRule(env: Env, positionId: string, sourceText: string, mint: string, poolId: string | null): Promise<{ proposal: JsonRecord; model: string }> {
  const baseRule = {
    network: NETWORK,
    mint,
    metric: "selected_pool_liquidity_usd",
    poolIds: [poolId || "pool-unavailable"],
    lookbackHours: 24,
    operator: "percent_change_below",
    thresholdPercent: -25,
    source: "coingecko_onchain_pool_snapshots",
    maxObservationAgeMinutes: 90,
    missingData: "UNKNOWN",
  };
  try {
    const generated = await openAiJson(env, "You propose a bounded monitoring rule for a read-only crypto evidence app. Return JSON only. The mint and source are fixed. Never invent a pool id. Only choose selected_pool_liquidity_usd, pool_trade_count or pool_volume_usd. Threshold must be between -99.99 and 99.99. Missing data must be UNKNOWN.", JSON.stringify({ sourceText, fixedMint: mint, verifiedPoolId: poolId, baseRule }));
    const proposal = {
      ...baseRule,
      ...generated,
      mint,
      network: NETWORK,
      poolIds: [poolId || "pool-unavailable"],
      source: "coingecko_onchain_pool_snapshots",
      missingData: "UNKNOWN",
    };
    const checked = RuleSchema.parse(proposal);
    return { proposal: { ...checked, plainEnglish: plainRule(checked), rationale: typeof generated.rationale === "string" ? generated.rationale : "The rule stays tied to a verified CoinGecko pool observation." }, model: env.LLM_MODEL || "gpt-4o-mini" };
  } catch {
    const checked = RuleSchema.parse(baseRule);
    return { proposal: { ...checked, plainEnglish: plainRule(checked), rationale: "The OpenAI proposal was unavailable, so Anchor returned a conservative deterministic draft for review. It is not active until approval." }, model: "deterministic-fallback" };
  }
}

async function handleWallet({ request, env }: RequestContext, address: string, origin?: string): Promise<Response> {
  if (!validAddress(address)) return error("Enter a valid Solana public address.", 422, origin);
  try {
    const wallet = await walletSnapshot(env, address);
    const tokenList = Array.isArray(wallet.tokens) ? wallet.tokens as NormalizedWalletToken[] : [];
    const market = [];
    for (const token of tokenList.slice(0, 5)) {
      try {
        market.push(await marketSummary(env, token.mint));
      } catch {
        market.push({ mint: token.mint, status: "unavailable", source: "CoinGecko Analyst" });
      }
    }
    return response({ ...wallet, market, disclosure: "Public chain data only. Address entry does not prove ownership or cost basis." }, 200, origin);
  } catch (cause) {
    return error(cause instanceof Error ? cause.message : "Wallet data unavailable.", 502, origin);
  }
}

async function handleTransaction({ env }: RequestContext, signature: string, origin?: string): Promise<Response> {
  try {
    return response(await transactionAudit(env, signature), 200, origin);
  } catch (cause) {
    return error(cause instanceof Error ? cause.message : "Transaction data unavailable.", 502, origin);
  }
}

async function handleQuote({ request, env }: RequestContext, origin?: string): Promise<Response> {
  const body = await bodyJson(request);
  const mint = body.mint;
  const amountRaw = body.amountRaw;
  if (!validMint(mint) || typeof amountRaw !== "string" || !/^[0-9]{1,30}$/.test(amountRaw) || BigInt(amountRaw) <= 0n) return error("A verified mint and positive raw base-unit amount are required.", 422, origin);
  try {
    const quote = await jupiterQuote(env, mint, amountRaw);
    return response({ quote, disclosure: "Jupiter quote-only estimate. No transaction was built, signed or submitted.", reference: "CoinGecko remains the market-intelligence source." }, 200, origin);
  } catch (cause) {
    return error(cause instanceof Error ? cause.message : "Quote unavailable.", 502, origin);
  }
}

async function handlePositionCreate({ request, env }: RequestContext, origin?: string): Promise<Response> {
  const session = await sessionUser(request, env);
  if (!session) return error("A verified wallet session is required to save a private watch.", 401, origin);
  const body = await bodyJson(request);
  const walletAddress = body.walletAddress;
  const mint = body.mint;
  const label = typeof body.label === "string" ? body.label.slice(0, 80) : null;
  const thesisText = typeof body.thesisText === "string" ? body.thesisText.slice(0, 500) : "";
  if (!validAddress(walletAddress) || !validMint(mint) || !thesisText) return error("Wallet address, mint and thesis text are required.", 422, origin);
  const count = await env.DB.prepare("SELECT COUNT(*) as count FROM watched_positions WHERE user_id = ?1 AND status = 'active'").bind(session.userId).first<{ count: number }>();
  const max = Number(env.MAX_WATCHED_POSITIONS_PER_USER || "10");
  if ((count?.count || 0) >= max) return error("Watch limit reached for this account.", 429, origin);
  const positionId = id("position");
  const ruleNoteId = id("note");
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO watched_positions (id, user_id, wallet_address, mint, network, label, created_at, updated_at, next_check_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7, ?7)").bind(positionId, session.userId, walletAddress, mint, NETWORK, label, now),
    env.DB.prepare("INSERT INTO thesis_notes (id, position_id, text, created_at) VALUES (?1, ?2, ?3, ?4)").bind(ruleNoteId, positionId, thesisText, now),
  ]);
  await addTimeline(env, positionId, "reason_saved", "Your thesis was saved as a private note. It is not a market fact.", [], { noteId: ruleNoteId });
  return response({ positionId, status: "saved", nextCheckAt: now, disclosure: "A verified session is required for persistent monitoring; address entry alone is not ownership proof." }, 201, origin);
}

async function handlePropose({ request, env }: RequestContext, positionId: string, origin?: string): Promise<Response> {
  const session = await sessionUser(request, env);
  if (!session) return error("A verified wallet session is required.", 401, origin);
  const position = await env.DB.prepare("SELECT id, mint, user_id FROM watched_positions WHERE id = ?1 AND user_id = ?2").bind(positionId, session.userId).first<{ id: string; mint: string; user_id: string }>();
  if (!position) return error("Position not found.", 404, origin);
  const body = await bodyJson(request);
  const sourceText = typeof body.sourceText === "string" ? body.sourceText.slice(0, 500) : "";
  const poolId = typeof body.poolId === "string" ? body.poolId : null;
  if (!sourceText) return error("Describe the reason you are monitoring.", 422, origin);
  const result = await proposeRule(env, positionId, sourceText, position.mint, poolId);
  const latest = await env.DB.prepare("SELECT COALESCE(MAX(version), 0) as version FROM rule_versions WHERE position_id = ?1").bind(positionId).first<{ version: number }>();
  const ruleId = id("rule");
  const now = nowIso();
  await env.DB.prepare("INSERT INTO rule_versions (id, position_id, version, definition_json, source_text, status, created_at) VALUES (?1, ?2, ?3, ?4, ?5, 'draft', ?6)")
    .bind(ruleId, positionId, Number(latest?.version || 0) + 1, JSON.stringify(result.proposal), sourceText, now).run();
  return response({ ruleId, positionId, sourceText, ...result, approvalRequired: true }, 201, origin);
}

async function handleApprove({ request, env }: RequestContext, ruleId: string, origin?: string): Promise<Response> {
  const session = await sessionUser(request, env);
  if (!session) return error("A verified wallet session is required.", 401, origin);
  const draft = await env.DB.prepare("SELECT r.*, p.user_id FROM rule_versions r JOIN watched_positions p ON p.id = r.position_id WHERE r.id = ?1 AND p.user_id = ?2").bind(ruleId, session.userId).first<JsonRecord>();
  if (!draft) return error("Rule draft not found.", 404, origin);
  const parsed = JSON.parse(String(draft.definition_json));
  RuleSchema.parse(parsed);
  const now = nowIso();
  await env.DB.prepare("UPDATE rule_versions SET status = 'approved', approved_at = ?1 WHERE id = ?2 AND status = 'draft'").bind(now, ruleId).run();
  await addTimeline(env, String(draft.position_id), "rule_approved", "Monitoring approved: " + plainRule(parsed as Rule), [], { ruleVersionId: ruleId, rule: parsed });
  return response({ approved: true, ruleVersionId: ruleId, approvedAt: now }, 200, origin);
}

async function handleTimeline({ request, env }: RequestContext, positionId: string, origin?: string): Promise<Response> {
  const session = await sessionUser(request, env);
  if (!session) return error("A verified wallet session is required.", 401, origin);
  const owned = await env.DB.prepare("SELECT id FROM watched_positions WHERE id = ?1 AND user_id = ?2").bind(positionId, session.userId).first();
  if (!owned) return error("Position not found.", 404, origin);
  const rows = await env.DB.prepare("SELECT id, event_type, occurred_at, summary, evidence_ids_json, payload_json FROM timeline_events WHERE position_id = ?1 ORDER BY occurred_at DESC LIMIT 100").bind(positionId).all();
  return response({ positionId, events: (rows.results || []).map((row) => ({ ...row, evidenceIds: JSON.parse(String(row.evidence_ids_json)), payload: JSON.parse(String(row.payload_json)) })) }, 200, origin);
}

async function handleIncidents({ request, env }: RequestContext, origin?: string): Promise<Response> {
  const session = await sessionUser(request, env);
  if (!session) return error("A verified wallet session is required.", 401, origin);
  const rows = await env.DB.prepare("SELECT i.id, i.state, i.first_triggered_at, i.last_updated_at, p.mint, p.wallet_address FROM incidents i JOIN watched_positions p ON p.id = i.position_id WHERE p.user_id = ?1 ORDER BY i.last_updated_at DESC LIMIT 50").bind(session.userId).all();
  return response({ incidents: rows.results || [] }, 200, origin);
}

async function handlePositions({ request, env }: RequestContext, origin?: string): Promise<Response> {
  const session = await sessionUser(request, env);
  if (!session) return error("A verified wallet session is required.", 401, origin);
  if (request.method === "GET") {
    const rows = await env.DB.prepare("SELECT id, wallet_address, mint, network, label, status, created_at, last_attempted_at, last_success_at, next_check_at FROM watched_positions WHERE user_id = ?1 ORDER BY updated_at DESC").bind(session.userId).all();
    return response({ positions: rows.results || [], address: session.address }, 200, origin);
  }
  return handlePositionCreate({ request, env, ctx: {} as ExecutionContext }, origin);
}

async function storeObservation(env: Env, positionId: string, observation: Observation): Promise<void> {
  await env.DB.prepare("INSERT OR REPLACE INTO observations (id, position_id, source, metric, mint, pool_id, value, unit, observed_at, received_at, provenance, status, raw_json) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)")
    .bind(observation.id, positionId, observation.source, observation.metric, observation.mint, observation.poolId, observation.value, observation.unit, observation.observedAt, observation.receivedAt, observation.provenance, observation.status, JSON.stringify(observation)).run();
}

async function investigate(env: Env, incidentId: string, rule: Rule, observations: Observation[], trigger: string): Promise<{ report: Report; runId: string; model: string; validated: boolean }> {
  const runId = id("run");
  const startedAt = nowIso();
  const model = env.LLM_MODEL || "gpt-4o-mini";
  let report: Report;
  let status = "deterministic";
  let validation: JsonRecord = { ok: true, mode: "deterministic" };
  const input = JSON.stringify({ incidentId, approvedRule: rule, observations });
  try {
    const generated = await openAiJson(env, investigationSystemPrompt(), input);
    report = validateInvestigation(generated, observations);
    status = "validated";
    validation = { ok: true, mode: "openai", schemaVersion: "anchor.report.v1" };
  } catch (cause) {
    report = deterministicReport(incidentId, rule, observations.length ? "BREACHED" : "UNKNOWN", observations, ["OpenAI investigation unavailable or output failed validation.", cause instanceof Error ? cause.message : "unknown"]);
    validation = { ok: false, mode: "deterministic-fallback", reason: cause instanceof Error ? cause.message : "unknown" };
  }
  await env.DB.prepare("INSERT INTO investigation_runs (id, incident_id, trigger, status, tool_trace_json, report_json, validation_json, model, started_at, completed_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)")
    .bind(runId, incidentId, trigger, status, JSON.stringify({ tools: ["get_position", "get_rule_context", "get_market_snapshots"], observationIds: observations.map((item) => item.id) }), JSON.stringify(report), JSON.stringify(validation), model, startedAt, nowIso()).run();
  return { report, runId, model, validated: status === "validated" };
}

async function monitor(env: Env, trigger: string): Promise<JsonRecord> {
  const holder = id("lease");
  const now = nowIso();
  const leaseUntil = new Date(Date.now() + 50_000).toISOString();
  const lease = await env.DB.prepare("INSERT INTO scheduler_leases (name, holder, expires_at, acquired_at) VALUES ('global', ?1, ?2, ?3) ON CONFLICT(name) DO UPDATE SET holder = excluded.holder, expires_at = excluded.expires_at, acquired_at = excluded.acquired_at WHERE scheduler_leases.expires_at < ?3")
    .bind(holder, leaseUntil, now).run();
  if (!lease.meta.changes) return { trigger, status: "skipped", reason: "another scheduler lease is active", at: now };
  const rows = await env.DB.prepare("SELECT p.id, p.mint, r.id as rule_id, r.definition_json FROM watched_positions p JOIN rule_versions r ON r.position_id = p.id AND r.status = 'approved' WHERE p.status = 'active' AND (p.next_check_at IS NULL OR p.next_check_at <= ?1) ORDER BY p.next_check_at LIMIT 10").bind(now).all();
  let completed = 0;
  let breached = 0;
  const failures: string[] = [];
  for (const row of rows.results || []) {
    const positionId = String(row.id);
    const rule = RuleSchema.parse(JSON.parse(String(row.definition_json)));
    const attempt = nowIso();
    await env.DB.prepare("UPDATE watched_positions SET last_attempted_at = ?1 WHERE id = ?2").bind(attempt, positionId).run();
    try {
      const market = await marketSummary(env, rule.mint);
      const pool = Array.isArray(market.pools) ? (market.pools as JsonRecord[]).find((item) => item.id === rule.poolIds[0]) || market.pools[0] as JsonRecord | undefined : undefined;
      const value = pool ? numeric(pool.liquidityUsd) : null;
      const observedAt = typeof pool?.observedAt === "string" ? pool.observedAt : attempt;
      const current: Observation = { id: id("obs"), source: "coingecko", metric: rule.metric, mint: rule.mint, poolId: rule.poolIds[0] || null, value, unit: "USD", observedAt, receivedAt: attempt, provenance: "CoinGecko Onchain pool snapshot; Market data by CoinGecko", status: value === null ? "unavailable" : "live" };
      await storeObservation(env, positionId, current);
      const previousRow = await env.DB.prepare("SELECT raw_json FROM observations WHERE position_id = ?1 AND metric = ?2 AND id != ?3 ORDER BY received_at DESC LIMIT 1").bind(positionId, rule.metric, current.id).first<{ raw_json: string }>();
      const previous = previousRow ? JSON.parse(previousRow.raw_json) as Observation : null;
      const evaluation = evaluateRule(rule, current, previous, Date.now());
      const windowStart = new Date(Math.floor(Date.now() / (rule.lookbackHours * 3_600_000)) * rule.lookbackHours * 3_600_000).toISOString();
      const dedupeKey = positionId + ":" + String(row.rule_id) + ":" + windowStart;
      let incidentId: string | null = null;
      if (evaluation.state === "BREACHED") {
        breached++;
        const existing = await env.DB.prepare("SELECT id FROM incidents WHERE dedupe_key = ?1").bind(dedupeKey).first<{ id: string }>();
        incidentId = existing?.id || id("incident");
        await env.DB.prepare("INSERT INTO incidents (id, position_id, rule_version_id, dedupe_key, state, first_triggered_at, last_updated_at) VALUES (?1, ?2, ?3, ?4, 'open', ?5, ?5) ON CONFLICT(dedupe_key) DO UPDATE SET state = 'open', last_updated_at = excluded.last_updated_at")
          .bind(incidentId, positionId, String(row.rule_id), dedupeKey, attempt).run();
        await addTimeline(env, positionId, "condition_triggered", "CoinGecko evidence crossed the approved boundary: " + evaluation.reason, [current.id], { observation: current, changePct: evaluation.changePct, ruleState: evaluation.state });
        const observations = previous ? [previous, current] : [current];
        const investigation = await investigate(env, incidentId, rule, observations, trigger);
        await addTimeline(env, positionId, "agent_investigated", investigation.validated ? "OpenAI report validated against persisted observations." : "Deterministic fact-only alert published; investigation pending.", observations.map((item) => item.id), { incidentId, runId: investigation.runId, report: investigation.report, model: investigation.model });
      }
      await env.DB.prepare("UPDATE watched_positions SET last_success_at = ?1, next_check_at = ?2, updated_at = ?1 WHERE id = ?3").bind(attempt, new Date(Date.now() + Number(env.DEFAULT_MONITOR_INTERVAL_MINUTES || "30") * 60_000).toISOString(), positionId).run();
      completed++;
    } catch (cause) {
      failures.push(positionId + ": " + (cause instanceof Error ? cause.message : "unknown"));
      await env.DB.prepare("UPDATE watched_positions SET next_check_at = ?1, updated_at = ?2 WHERE id = ?3").bind(new Date(Date.now() + 10 * 60_000).toISOString(), attempt, positionId).run();
    }
  }
  await env.DB.prepare("UPDATE scheduler_leases SET expires_at = ?1 WHERE name = 'global' AND holder = ?2").bind(new Date().toISOString(), holder).run();
  return { trigger, status: "completed", at: now, selected: rows.results?.length || 0, completed, breached, failures };
}

async function route(context: RequestContext): Promise<Response> {
  const { request, env } = context;
  const url = new URL(request.url);
  const origin = request.headers.get("origin") || undefined;
  if (request.method === "OPTIONS") {
    if (origin && !origins(env).has(origin)) return new Response(null, { status: 403 });
    return new Response(null, { status: 204, headers: { "access-control-allow-origin": origin || "*", "access-control-allow-credentials": "true", "access-control-allow-headers": "content-type, x-anchor-cron-secret", "access-control-allow-methods": "GET,POST,PATCH,OPTIONS", "access-control-max-age": "600" } });
  }
  if (!isSameOrigin(request, env)) return error("Origin is not allowed.", 403, origin);
  try {
    if (url.pathname === "/v1/health" && request.method === "GET") return response(await health(env), 200, origin);
    const walletMatch = url.pathname.match(/^\/v1\/wallet\/([^/]+)$/);
    if (walletMatch && request.method === "GET") return handleWallet(context, decodeURIComponent(walletMatch[1]), origin);
    const transactionMatch = url.pathname.match(/^\/v1\/transactions\/([^/]+)$/);
    if (transactionMatch && request.method === "GET") return handleTransaction(context, decodeURIComponent(transactionMatch[1]), origin);
    const marketMatch = url.pathname.match(/^\/v1\/market\/([^/]+)$/);
    if (marketMatch && request.method === "GET") {
      const mint = decodeURIComponent(marketMatch[1]);
      if (!validMint(mint)) return error("Invalid mint.", 422, origin);
      try { return response(await marketSummary(env, mint), 200, origin); } catch (cause) { return error(cause instanceof Error ? cause.message : "Market data unavailable.", 502, origin); }
    }
    if (url.pathname === "/v1/auth/challenge" && request.method === "POST") return handleChallenge(context, origin);
    if (url.pathname === "/v1/auth/verify" && request.method === "POST") return handleVerify(context, origin);
    if (url.pathname === "/v1/positions" && (request.method === "GET" || request.method === "POST")) return handlePositions(context, origin);
    const proposeMatch = url.pathname.match(/^\/v1\/positions\/([^/]+)\/rules\/propose$/);
    if (proposeMatch && request.method === "POST") return handlePropose(context, decodeURIComponent(proposeMatch[1]), origin);
    const approveMatch = url.pathname.match(/^\/v1\/rules\/([^/]+)\/approve$/);
    if (approveMatch && request.method === "POST") return handleApprove(context, decodeURIComponent(approveMatch[1]), origin);
    const timelineMatch = url.pathname.match(/^\/v1\/timeline\/([^/]+)$/);
    if (timelineMatch && request.method === "GET") return handleTimeline(context, decodeURIComponent(timelineMatch[1]), origin);
    if (url.pathname === "/v1/incidents" && request.method === "GET") return handleIncidents(context, origin);
    if (url.pathname === "/v1/quotes/estimate" && request.method === "POST") return handleQuote(context, origin);
    if (url.pathname === "/internal/monitor" && request.method === "POST") {
      const expected = env.INTERNAL_CRON_SECRET;
      if (expected && request.headers.get("x-anchor-cron-secret") !== expected) return error("Not authorized.", 401, origin);
      return response(await monitor(env, "manual-internal"), 200, origin);
    }
    return error("Not found.", 404, origin);
  } catch (cause) {
    return error(cause instanceof Error ? cause.message : "Unexpected error.", 500, origin);
  }
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return route({ request, env, ctx });
  },
  scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): void {
    ctx.waitUntil(monitor(env, "cloudflare-cron"));
  },
};
