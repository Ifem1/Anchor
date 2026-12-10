import { SOL_MINT, USDC_MINT, type NormalizedWalletToken } from "@anchor/adapters";
import { deterministicReport, INVESTIGATION_RESPONSE_FORMAT, investigationSystemPrompt, validateInvestigation } from "@anchor/agent";
import { classifyLiquidityMovement, evaluateRule, percentChange, plainRule, selectBaseline } from "@anchor/engine";
import { RuleSchema, type Observation, type Quote, type Report, type Rule } from "@anchor/schemas";

const APP_VERSION = "0.1.0";
const NETWORK = "mainnet-beta";
const JSON_LIMIT = 64_000;
const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const MAX_WALLET_TOKENS = 250;

type JsonRecord = Record<string, unknown>;
type RequestContext = { request: Request; env: Env; ctx: ExecutionContext };
type MarketPool = JsonRecord & { id: string; liquidityUsd: number | null; volume24hUsd: number | null; tradeCount24h: number | null };
type AgentToolCall = { name: string; input: JsonRecord; output: unknown; startedAt: string; completedAt: string; status: "ok" | "error"; error?: string };
type LeaseGuard = () => Promise<void>;

function nowIso(): string {
  return new Date().toISOString();
}

function id(prefix: string): string {
  return prefix + "_" + crypto.randomUUID().replaceAll("-", "");
}

function origins(env: Env): Set<string> {
  return new Set((env.ALLOWED_ORIGINS || "http://localhost:3000").split(",").map((item) => item.trim()).filter(Boolean));
}

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

class ProviderBudgetError extends Error {
  provider: string;
  constructor(provider: string) {
    super(provider + " provider budget is exhausted or disabled");
    this.provider = provider;
  }
}

class LeaseLostError extends Error {
  constructor() { super("Scheduler lease ownership was lost; work was not committed as successful."); }
}

const providerInFlight = new Map<string, Promise<unknown>>();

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
  if (contentLength > JSON_LIMIT) throw new HttpError(413, "Request body too large");
  const text = await request.text();
  if (text.length > JSON_LIMIT) throw new HttpError(413, "Request body too large");
  let parsed: unknown;
  try { parsed = text ? JSON.parse(text) : {}; } catch { throw new HttpError(400, "Request body must be valid JSON."); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new HttpError(400, "Expected a JSON object");
  return parsed as JsonRecord;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((item) => item.toString(16).padStart(2, "0")).join("");
}

function providerLimit(env: Env, provider: string): number {
  if (env.ZERO_BUDGET_MODE === "true") return 0;
  const limits: Record<string, string | undefined> = {
    coingecko: env.GLOBAL_COINGECKO_CALLS_PER_HOUR,
    helius: env.GLOBAL_HELIUS_CALLS_PER_HOUR,
    jupiter: env.GLOBAL_JUPITER_CALLS_PER_HOUR,
    openai: env.GLOBAL_OPENAI_CALLS_PER_HOUR,
  };
  return Math.max(0, Number(limits[provider] || "0"));
}

async function reserveProviderBudget(env: Env, provider: string): Promise<void> {
  const limit = providerLimit(env, provider);
  const globalLimit = env.ZERO_BUDGET_MODE === "true" ? 0 : Math.max(0, Number(env.GLOBAL_PROVIDER_BUDGET_PER_HOUR || "0"));
  if (limit <= 0 || globalLimit <= 0) throw new ProviderBudgetError(provider);
  const windowStart = Math.floor(Date.now() / 3_600_000) * 3_600_000;
  const timestamp = nowIso();
  const result = await env.DB.batch([
    env.DB.prepare("INSERT INTO provider_budget_buckets (provider, window_start, count, updated_at) VALUES (?1, ?2, 1, ?3) ON CONFLICT(provider, window_start) DO UPDATE SET count = count + 1, updated_at = excluded.updated_at WHERE count < ?4").bind(provider, windowStart, timestamp, limit),
    env.DB.prepare("INSERT INTO provider_budget_buckets (provider, window_start, count, updated_at) VALUES ('global', ?1, 1, ?2) ON CONFLICT(provider, window_start) DO UPDATE SET count = count + 1, updated_at = excluded.updated_at WHERE count < ?3").bind(windowStart, timestamp, globalLimit),
  ]);
  if (!result[0]?.meta.changes || !result[1]?.meta.changes) throw new ProviderBudgetError(provider);
}

async function reserveResourceBudget(env: Env, resource: string, units: number, limit: number): Promise<void> {
  if (env.ZERO_BUDGET_MODE === "true" || !Number.isFinite(units) || units <= 0 || !Number.isFinite(limit) || limit <= 0) throw new ProviderBudgetError(resource);
  const windowStart = Math.floor(Date.now() / 3_600_000) * 3_600_000;
  const result = await env.DB.prepare("INSERT INTO resource_budget_buckets (resource, window_start, used, updated_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(resource, window_start) DO UPDATE SET used = used + excluded.used, updated_at = excluded.updated_at WHERE used + excluded.used <= ?5")
    .bind(resource, windowStart, units, nowIso(), limit).run();
  if (!result.meta.changes) throw new ProviderBudgetError(resource);
}

async function pruneProviderData(env: Env): Promise<void> {
  const cutoff = Date.now() - 2 * 3_600_000;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM provider_cache WHERE expires_at < ?1").bind(Date.now()),
    env.DB.prepare("DELETE FROM provider_budget_buckets WHERE window_start < ?1").bind(cutoff),
    env.DB.prepare("DELETE FROM resource_budget_buckets WHERE window_start < ?1").bind(cutoff),
  ]);
}

async function cachedProvider<T>(env: Env, provider: string, cacheKey: string, loader: () => Promise<T>, ttlSeconds = Number(env.PROVIDER_CACHE_TTL_SECONDS || "30")): Promise<T> {
  const hashed = provider + ":" + await sha256Hex(cacheKey);
  const cached = await env.DB.prepare("SELECT response_json, expires_at FROM provider_cache WHERE cache_key = ?1").bind(hashed).first<{ response_json: string; expires_at: number }>();
  if (cached && Number(cached.expires_at) > Date.now()) {
    try { return JSON.parse(cached.response_json) as T; } catch { /* replace corrupt cache below */ }
  }
  const existing = providerInFlight.get(hashed);
  if (existing) return await existing as T;
  const promise = (async () => {
    await pruneProviderData(env);
    const secondRead = await env.DB.prepare("SELECT response_json, expires_at FROM provider_cache WHERE cache_key = ?1").bind(hashed).first<{ response_json: string; expires_at: number }>();
    if (secondRead && Number(secondRead.expires_at) > Date.now()) {
      try { return JSON.parse(secondRead.response_json) as T; } catch { /* refresh corrupt cache below */ }
    }
    await reserveProviderBudget(env, provider);
    const value = await loader();
    const json = JSON.stringify(value);
    if (json.length <= 512_000) {
      await env.DB.prepare("INSERT OR REPLACE INTO provider_cache (cache_key, provider, response_json, expires_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5)").bind(hashed, provider, json, Date.now() + Math.max(1, ttlSeconds) * 1000, nowIso()).run();
    }
    return value;
  })();
  providerInFlight.set(hashed, promise);
  try { return await promise as T; } finally { providerInFlight.delete(hashed); }
}

async function rateLimit(request: Request, env: Env, scope: string, limit: number, windowMs: number, identity?: string): Promise<boolean> {
  const client = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "anonymous";
  const bucketKey = await sha256Hex(scope + ":" + client + ":" + (identity || "") + ":" + (env.SESSION_SECRET || "anchor-rate-limit"));
  const windowStart = Math.floor(Date.now() / windowMs) * windowMs;
  const result = await env.DB.prepare("INSERT INTO rate_limit_buckets (bucket_key, window_start, count, updated_at) VALUES (?1, ?2, 1, ?3) ON CONFLICT(bucket_key, window_start) DO UPDATE SET count = count + 1, updated_at = excluded.updated_at WHERE count < ?4")
    .bind(bucketKey, windowStart, nowIso(), limit).run();
  if (Math.random() < 0.01) await env.DB.prepare("DELETE FROM rate_limit_buckets WHERE window_start < ?1").bind(Date.now() - 3_600_000).run();
  return Boolean(result.meta.changes);
}

function base58Decode(value: string): Uint8Array {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const bytes: number[] = [];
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

function base58Encode(value: Uint8Array): string {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const digits = [0];
  for (const byte of value) {
    let carry = byte;
    for (let i = 0; i < digits.length; i++) {
      const next = digits[i] * 256 + carry;
      digits[i] = next % 58;
      carry = Math.floor(next / 58);
    }
    while (carry) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }
  for (const byte of value) if (byte === 0) digits.push(0); else break;
  return digits.reverse().map((digit) => alphabet[digit]).join("");
}

function asArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

function validAddress(address: unknown): address is string {
  if (typeof address !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) return false;
  try { return base58Decode(address).byteLength === 32; } catch { return false; }
}

function validMint(mint: unknown): mint is string {
  return validAddress(mint);
}

function validSignature(signature: unknown): signature is string {
  if (typeof signature !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{80,100}$/.test(signature)) return false;
  try { return base58Decode(signature).byteLength === 64; } catch { return false; }
}

function getCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie") || "";
  const match = header.split(";").map((item) => item.trim()).find((item) => item.startsWith(name + "="));
  if (!match) return null;
  try { return decodeURIComponent(match.slice(name.length + 1)); } catch { return null; }
}

function sessionCookie(value: string, secure: boolean): string {
  return "anchor_session=" + encodeURIComponent(value) + "; HttpOnly; " + (secure ? "SameSite=None; Secure" : "SameSite=Lax") + "; Path=/; Max-Age=604800; Priority=High";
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
  return cachedProvider(env, "helius", "rpc:" + method + ":" + JSON.stringify(params), async () => {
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
  });
}

async function coinGecko(env: Env, path: string): Promise<JsonRecord> {
  const base = (env.COINGECKO_BASE_URL || "https://pro-api.coingecko.com/api/v3").replace(/\/$/, "");
  return cachedProvider(env, "coingecko", path, async () => {
    const result = await fetch(base + path, {
      headers: { accept: "application/json", "x-cg-pro-api-key": env.COINGECKO_PRO_API_KEY },
      signal: AbortSignal.timeout(15_000),
    });
    const json = await result.json() as unknown;
    if (!result.ok) throw new Error("CoinGecko " + result.status);
    if (!json || typeof json !== "object") throw new Error("CoinGecko returned invalid JSON");
    return json as JsonRecord;
  });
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

function nestedNumber(value: unknown, key: string): number | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return numeric((value as JsonRecord)[key]);
}

function poolTradeCount(attributes: JsonRecord): number | null {
  const h24 = attributes.transactions && typeof attributes.transactions === "object" && !Array.isArray(attributes.transactions) ? (attributes.transactions as JsonRecord).h24 : null;
  const buys = h24 && typeof h24 === "object" && !Array.isArray(h24) ? numeric((h24 as JsonRecord).buys) : null;
  const sells = h24 && typeof h24 === "object" && !Array.isArray(h24) ? numeric((h24 as JsonRecord).sells) : null;
  return buys === null && sells === null ? null : (buys || 0) + (sells || 0);
}

function poolVolume24h(attributes: JsonRecord): number | null {
  const volume = attributes.volume_usd;
  if (volume && typeof volume === "object" && !Array.isArray(volume)) return nestedNumber(volume, "h24");
  return numeric(attributes.volume_usd_24h ?? attributes.volume_24h_usd);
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

async function marketSummary(env: Env, mint: string, pinnedPoolIds: string[] = []): Promise<JsonRecord> {
  if (env.REDUCED_DATA_MODE === "true") {
    return {
      mint,
      network: NETWORK,
      source: "reduced-data-mode",
      attribution: "No provider request made; CoinGecko evidence is unavailable in reduced-data mode.",
      observedAt: nowIso(),
      token: { id: null, name: null, symbol: null, priceUsd: null, volume24hUsd: null, marketCapUsd: null },
      pools: [],
      crossPool: { totalLiquidityUsd: null, knownLiquidityUsd: null, poolCount: 0, requestedPoolCount: 0, coveredPoolCount: 0, coverageStatus: "unavailable", missingPoolIds: [], source: "reduced-data-mode" },
      coverage: "Reduced-data mode is active. No live market conclusion is available; cached provider snapshots may still be reviewed separately.",
    };
  }
  const token = await coinGecko(env, "/onchain/networks/solana/tokens/" + encodeURIComponent(mint));
  const tokenAttrs = cgAttributes(token);
  const dynamicPoolIds = findPoolIds(token);
  const approvedPoolIds = pinnedPoolIds.filter((poolId) => typeof poolId === "string" && poolId.length > 0);
  const poolIds = (approvedPoolIds.length ? [...new Set([...approvedPoolIds, ...dynamicPoolIds])] : dynamicPoolIds).slice(0, approvedPoolIds.length ? 6 : 3);
  const pools: MarketPool[] = [];
  for (const poolId of poolIds) {
    try {
      const endpointPoolId = poolId.replace(/^solana_/, "");
      const pool = await coinGecko(env, "/onchain/networks/solana/pools/" + encodeURIComponent(endpointPoolId));
      const attrs = cgAttributes(pool);
      pools.push({
        id: poolId,
        name: attrs.name || attrs.pool_name || poolId,
        liquidityUsd: numeric(attrs.reserve_in_usd ?? attrs.reserve_usd ?? attrs.liquidity_usd),
        volume24hUsd: poolVolume24h(attrs),
        tradeCount24h: poolTradeCount(attrs),
        priceUsd: numeric(attrs.base_token_price_usd ?? attrs.price_usd),
        priceChange24hPct: attrs.price_change_percentage && typeof attrs.price_change_percentage === "object" && !Array.isArray(attrs.price_change_percentage) ? numeric((attrs.price_change_percentage as JsonRecord).h24) : null,
        observedAt: nowIso(),
        source: "CoinGecko Onchain",
      });
    } catch (poolError) {
      pools.push({ id: poolId, name: poolId, liquidityUsd: null, volume24hUsd: null, tradeCount24h: null, observedAt: nowIso(), source: "CoinGecko Onchain", error: poolError instanceof Error ? poolError.message : "unavailable" });
    }
  }
  const requestedPoolCount = poolIds.length;
  const coveredPools = pools.filter((pool) => pool.liquidityUsd !== null);
  const missingPoolIds = pools.filter((pool) => pool.liquidityUsd === null).map((pool) => pool.id);
  const coverageStatus = requestedPoolCount === 0 ? "unavailable" : coveredPools.length === requestedPoolCount ? "complete" : coveredPools.length ? "partial" : "unavailable";
  const totalLiquidityUsd = coverageStatus === "complete" ? coveredPools.reduce((sum, pool) => sum + (pool.liquidityUsd || 0), 0) : null;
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
    crossPool: { totalLiquidityUsd, knownLiquidityUsd: coveredPools.reduce((sum, pool) => sum + (pool.liquidityUsd || 0), 0) || null, poolCount: pools.length, requestedPoolCount, coveredPoolCount: coveredPools.length, coverageStatus, missingPoolIds, source: pinnedPoolIds.length ? "CoinGecko relationship plus independently refreshed approved pool identities; complete only for the returned tracked pool set" : "CoinGecko top-pool relationship; complete only for the returned tracked pool set" },
    coverage: pools.length ? "CoinGecko top pools are tracked as an explicit set; incomplete pool responses are unavailable, not zero liquidity." : "Pool coverage unavailable.",
  };
}

function poolForRule(market: JsonRecord, poolId: string): MarketPool | null {
  const pools = Array.isArray(market.pools) ? market.pools as MarketPool[] : [];
  return pools.find((pool) => pool.id === poolId) || null;
}

function marketMetricValue(rule: Rule, market: JsonRecord, pool: MarketPool | null): number | null {
  if (!pool) return null;
  if (rule.metric === "selected_pool_liquidity_usd") return pool.liquidityUsd;
  if (rule.metric === "pool_volume_usd") return pool.volume24hUsd;
  if (rule.metric === "pool_trade_count") return pool.tradeCount24h;
  const crossPool = market.crossPool && typeof market.crossPool === "object" && !Array.isArray(market.crossPool) ? market.crossPool as JsonRecord : {};
  const total = numeric(crossPool.totalLiquidityUsd);
  if ((rule.metric === "cross_pool_liquidity_usd" || rule.metric === "selected_pool_share_pct") && crossPool.coverageStatus !== "complete") return null;
  if (rule.metric === "cross_pool_liquidity_usd") return total;
  return total && pool.liquidityUsd !== null ? (pool.liquidityUsd / total) * 100 : null;
}

function marketContext(market: JsonRecord): Observation["context"] {
  const pools = Array.isArray(market.pools) ? (market.pools as JsonRecord[]).map((pool) => ({
    id: String(pool.id),
    liquidityUsd: numeric(pool.liquidityUsd),
    volume24hUsd: numeric(pool.volume24hUsd),
    tradeCount24h: numeric(pool.tradeCount24h),
  })) : [];
  const crossPool = market.crossPool && typeof market.crossPool === "object" && !Array.isArray(market.crossPool) ? market.crossPool as JsonRecord : {};
  return {
    pools,
    totalLiquidityUsd: numeric(crossPool.totalLiquidityUsd),
    knownLiquidityUsd: numeric(crossPool.knownLiquidityUsd),
    coverageStatus: crossPool.coverageStatus === "complete" || crossPool.coverageStatus === "partial" || crossPool.coverageStatus === "unavailable" ? crossPool.coverageStatus : "unavailable",
    coveredPoolCount: numeric(crossPool.coveredPoolCount) ?? undefined,
    requestedPoolCount: numeric(crossPool.requestedPoolCount) ?? undefined,
    missingPoolIds: Array.isArray(crossPool.missingPoolIds) ? crossPool.missingPoolIds.filter((item): item is string => typeof item === "string") : [],
    trackedPoolIds: pools.map((pool) => pool.id).sort(),
    poolSetId: pools.map((pool) => pool.id).sort().join("|"),
    evidenceLevel: "reserve-only",
  };
}

function normalizeTokens(owner: string, tokenProgram: string, value: unknown): NormalizedWalletToken[] {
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
    return [{ mint, rawAmount, decimals, uiAmount, tokenAccount: pubkey, owner, tokenProgram }];
  });
}

async function walletSnapshot(env: Env, address: string): Promise<JsonRecord> {
  if (env.REDUCED_DATA_MODE === "true") {
    return {
      address,
      network: NETWORK,
      observedAt: nowIso(),
      slot: null,
      sol: null,
      tokens: [],
      history: { completeness: "reduced-data-mode; no Solana request was made" },
      coverage: { tokenPrograms: [TOKEN_PROGRAM, TOKEN_2022_PROGRAM], aggregatedByMint: true, tokenAccountsIncluded: 0, reducedDataMode: true },
      source: "reduced-data-mode",
    };
  }
  const [balance, splTokens, token2022Tokens] = await Promise.all([
    rpc<{ value: number; context?: { slot: number } }>(env, "getBalance", [address, { commitment: "confirmed" }]),
    rpc<unknown>(env, "getTokenAccountsByOwner", [address, { programId: TOKEN_PROGRAM }, { encoding: "jsonParsed", commitment: "confirmed" }]),
    rpc<unknown>(env, "getTokenAccountsByOwner", [address, { programId: TOKEN_2022_PROGRAM }, { encoding: "jsonParsed", commitment: "confirmed" }]),
  ]);
  const accounts = [...normalizeTokens(address, TOKEN_PROGRAM, splTokens), ...normalizeTokens(address, TOKEN_2022_PROGRAM, token2022Tokens)];
  const byMint = new Map<string, NormalizedWalletToken>();
  for (const token of accounts) {
    const existing = byMint.get(token.mint);
    if (!existing) {
      byMint.set(token.mint, { ...token, tokenAccounts: [token.tokenAccount] });
      continue;
    }
    const decimals = existing.decimals === token.decimals ? existing.decimals : Math.max(existing.decimals, token.decimals);
    const scaleExisting = 10n ** BigInt(decimals - existing.decimals);
    const scaleIncoming = 10n ** BigInt(decimals - token.decimals);
    const total = BigInt(existing.rawAmount) * scaleExisting + BigInt(token.rawAmount) * scaleIncoming;
    existing.rawAmount = total.toString();
    existing.decimals = decimals;
    existing.uiAmount = Number(total) / 10 ** decimals;
    existing.tokenAccounts = [...(existing.tokenAccounts || []), token.tokenAccount];
    existing.tokenProgram = existing.tokenProgram === token.tokenProgram ? existing.tokenProgram : "spl-token+token-2022";
  }
  const normalized = [...byMint.values()].slice(0, MAX_WALLET_TOKENS);
  return {
    address,
    network: NETWORK,
    observedAt: nowIso(),
    slot: balance.context?.slot ?? null,
    sol: { rawLamports: String(balance.value), amount: balance.value / 1e9, decimals: 9 },
    tokens: normalized,
    history: { completeness: "recent balance snapshot; full transaction history is not assumed" },
    coverage: { tokenPrograms: [TOKEN_PROGRAM, TOKEN_2022_PROGRAM], aggregatedByMint: true, tokenAccountsIncluded: accounts.length },
    source: "Helius Solana mainnet RPC",
  };
}

type TokenBalance = { mint: string; owner?: string; amount: string; decimals: number };

function tokenBalances(value: unknown, walletOwner?: string): TokenBalance[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): TokenBalance[] => {
    if (!item || typeof item !== "object") return [];
    const x = item as JsonRecord;
    const mint = typeof x.mint === "string" ? x.mint : null;
    const tokenOwner = typeof x.owner === "string" ? x.owner : undefined;
    const ui = x.uiTokenAmount;
    if (!mint || !ui || typeof ui !== "object") return [];
    const amount = typeof (ui as JsonRecord).amount === "string" ? (ui as JsonRecord).amount as string : null;
    const decimals = numeric((ui as JsonRecord).decimals);
    if (!amount || decimals === null) return [];
    if (walletOwner && tokenOwner !== walletOwner) return [];
    return [{ mint, owner: tokenOwner, amount, decimals }];
  });
}

async function transactionAudit(env: Env, signature: string, owner?: string): Promise<JsonRecord> {
  if (!validSignature(signature)) throw new HttpError(422, "Signature format is not valid");
  if (owner && !validAddress(owner)) throw new HttpError(422, "Wallet address format is not valid");
  if (env.REDUCED_DATA_MODE === "true") return { signature, owner: owner || null, network: NETWORK, status: "unavailable", classification: "reduced-data-mode", source: "reduced-data-mode", disclosure: "No Solana request was made." };
  const transaction = await rpc<JsonRecord | null>(env, "getTransaction", [signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]);
  if (!transaction) return { signature, owner: owner || null, network: NETWORK, status: "not-found", classification: "missing history", source: "Helius Solana mainnet RPC" };
  const meta = transaction.meta;
  const pre = meta && typeof meta === "object" ? tokenBalances((meta as JsonRecord).preTokenBalances, owner) : [];
  const post = meta && typeof meta === "object" ? tokenBalances((meta as JsonRecord).postTokenBalances, owner) : [];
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
    owner: owner || null,
    walletScope: owner ? "deltas filtered to the requested wallet owner" : "global transaction token deltas; provide wallet address for wallet-specific reconciliation",
    fairness: "unverified without a saved contemporaneous quote",
    source: "Helius Solana mainnet RPC",
  };
}

function quoteFromJson(inputMint: string, amount: string, walletAddress: string, json: JsonRecord, receivedAt: string): Quote {
  const out = typeof json.outAmount === "string" ? json.outAmount : null;
  const router = typeof json.router === "string" ? json.router : null;
  return {
    id: id("quote"),
    walletAddress,
    inputMint,
    outputMint: USDC_MINT,
    inputAmountRaw: amount,
    outputAmountRaw: out,
    outputDecimals: 6,
    receivedAt,
    expiresAt: new Date(Date.parse(receivedAt) + 60_000).toISOString(),
    router,
    priceImpactPct: typeof json.priceImpactPct === "string" ? json.priceImpactPct : null,
    routePlan: Array.isArray(json.routePlan) ? json.routePlan : null,
    status: out ? "quoted" : "no-route",
    message: out ? "Quote-only estimate; no transaction was built or submitted." : "No supported route was returned; exit value is unknown.",
  };
}

async function jupiterQuote(env: Env, inputMint: string, amount: string, walletAddress: string): Promise<Quote> {
  if (env.REDUCED_DATA_MODE === "true") { const receivedAt = nowIso(); return { id: id("quote"), walletAddress, inputMint, outputMint: USDC_MINT, inputAmountRaw: amount, outputDecimals: 6, outputAmountRaw: null, receivedAt, expiresAt: new Date(Date.parse(receivedAt) + 60_000).toISOString(), router: null, priceImpactPct: null, routePlan: null, status: "unavailable", message: "Reduced-data mode is active; no Jupiter request was made." }; }
  return cachedProvider(env, "jupiter", "quote:" + walletAddress + ":" + inputMint + ":" + amount, async () => {
    const receivedAt = nowIso();
    const base = (env.JUPITER_BASE_URL || "https://api.jup.ag/swap/v2").replace(/\/$/, "");
    const url = base + "/order?inputMint=" + encodeURIComponent(inputMint) + "&outputMint=" + encodeURIComponent(USDC_MINT) + "&amount=" + encodeURIComponent(amount);
    const headers: HeadersInit = { accept: "application/json" };
    if (env.JUPITER_API_KEY) headers["x-api-key"] = env.JUPITER_API_KEY;
    const result = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
    const json = await result.json() as unknown;
    if (result.status === 404 || result.status === 400) return { id: id("quote"), walletAddress, inputMint, outputMint: USDC_MINT, inputAmountRaw: amount, outputAmountRaw: null, outputDecimals: 6, receivedAt, expiresAt: new Date(Date.parse(receivedAt) + 60_000).toISOString(), router: null, priceImpactPct: null, routePlan: null, status: "no-route", message: "No supported route was returned; exit value is unknown." };
    if (!result.ok || !json || typeof json !== "object") throw new Error("Jupiter " + result.status);
    return quoteFromJson(inputMint, amount, walletAddress, json as JsonRecord, receivedAt);
  }, 10);
}

async function openAiJson(env: Env, system: string, user: string, responseFormat: unknown = { type: "json_object" }): Promise<JsonRecord> {
  const responseFormatKey = JSON.stringify(responseFormat);
  return cachedProvider(env, "openai", "json:" + await sha256Hex(system + "\n" + user + "\n" + responseFormatKey), async () => {
    const maxTokens = 900;
    await reserveResourceBudget(env, "openai_tokens", maxTokens, Number(env.OPENAI_TOKEN_BUDGET_PER_HOUR || env.GLOBAL_TOKEN_BUDGET_PER_HOUR || "0"));
    await reserveResourceBudget(env, "openai_cents", Number(env.OPENAI_ESTIMATED_COST_CENTS || "1"), Number(env.GLOBAL_MONETARY_BUDGET_CENTS_PER_HOUR || "0"));
    const result = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + env.OPENAI_API_KEY },
      body: JSON.stringify({
        model: env.LLM_MODEL || "gpt-4o-mini",
        temperature: 0,
        max_tokens: maxTokens,
        response_format: responseFormat,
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
  }, 300);
}

function isSameOrigin(request: Request, env: Env): boolean {
  const origin = request.headers.get("origin");
  return !origin || origins(env).has(origin);
}

async function addTimeline(env: Env, positionId: string, eventType: string, summary: string, evidenceIds: string[], payload: unknown): Promise<void> {
  await env.DB.prepare("INSERT INTO timeline_events (id, position_id, event_type, occurred_at, summary, evidence_ids_json, payload_json) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
    .bind(id("event"), positionId, eventType, nowIso(), summary, JSON.stringify(evidenceIds), JSON.stringify(payload)).run();
}

async function runAgentTools(env: Env, position: JsonRecord, rule: Rule, observations: Observation[], leaseGuard?: LeaseGuard): Promise<{ calls: AgentToolCall[]; results: JsonRecord }> {
  const calls: AgentToolCall[] = [];
  const results: JsonRecord = {};
  const maxCalls = Math.max(1, Number(env.MAX_AGENT_TOOL_CALLS_PER_RUN || "8"));
  const execute = async (name: string, input: JsonRecord, fn: () => Promise<unknown>): Promise<unknown> => {
    if (calls.length >= maxCalls) throw new Error("Agent tool budget exhausted");
    await leaseGuard?.();
    const startedAt = nowIso();
    let output: unknown;
    try {
      output = await fn();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "unknown";
      calls.push({ name, input, output: null, startedAt, completedAt: nowIso(), status: "error", error: message });
      return { error: message };
    }
    await leaseGuard?.();
    calls.push({ name, input, output, startedAt, completedAt: nowIso(), status: "ok" });
    return output;
  };
  const hasPoolContext = observations.some((item) => (item.context?.pools.length || 0) > 1);
  const plan: Array<{ name: string; reason: string }> = [
    { name: "get_market_snapshots", reason: "Every conclusion starts from persisted CoinGecko observations." },
    { name: "get_rule_context", reason: "The approved rule and exact pool identity must remain visible to the investigator." },
  ];
  if (rule.metric === "cross_pool_liquidity_usd" || rule.metric === "selected_pool_share_pct" || hasPoolContext) plan.push({ name: "get_pool_events", reason: "Multiple tracked pools or a cross-pool metric makes migration/withdrawal classification relevant." });
  if (typeof position.wallet_address === "string" && position.wallet_address) plan.push({ name: "get_position", reason: "A wallet-scoped position can establish genuine Solana exposure." });
  if (plan.some((item) => item.name === "get_position") && rule.metric !== "pool_trade_count") plan.push({ name: "get_size_quote", reason: "A current wallet balance makes an amount-specific Jupiter quote useful as supporting exit evidence." });
  if (typeof position.signature === "string" && position.signature) plan.push({ name: "get_transaction", reason: "A saved transaction signature is available for wallet-specific reconciliation." });
  results.toolPlan = plan;
  const positionResult = async (): Promise<JsonRecord> => {
    const wallet = await walletSnapshot(env, String(position.wallet_address));
    const token = (wallet.tokens as NormalizedWalletToken[]).find((item) => item.mint === String(position.mint));
    return { position, wallet: { address: wallet.address, slot: wallet.slot, sol: wallet.sol, token: token || null, coverage: wallet.coverage } };
  };
  for (const item of plan) {
    if (item.name === "get_market_snapshots") results.get_market_snapshots = await execute(item.name, { observationIds: observations.map((observation) => observation.id) }, async () => ({ observations })) as JsonRecord;
    if (item.name === "get_rule_context") results.get_rule_context = await execute(item.name, { metric: rule.metric, poolIds: rule.poolIds }, async () => ({ approvedRule: rule, plainEnglish: plainRule(rule) })) as JsonRecord;
    if (item.name === "get_position") results.get_position = await execute(item.name, { positionId: String(position.id), walletAddress: String(position.wallet_address) }, positionResult) as JsonRecord;
    if (item.name === "get_pool_events") results.get_pool_events = await execute(item.name, { mint: rule.mint, poolIds: rule.poolIds }, async () => {
      const current = observations[observations.length - 1];
      const baseline = observations[0];
      const currentPools = current?.context?.pools || [];
      const baselinePools = baseline?.context?.pools || [];
      const baselineById = new Map(baselinePools.map((pool) => [pool.id, pool]));
      return { currentObservationId: current?.id, baselineObservationId: baseline?.id, coverageStatus: current?.context?.coverageStatus || "unavailable", migrationClass: classifyLiquidityMovement(current || null, baseline || null, rule.poolIds[0]), migrations: currentPools.map((pool) => ({ poolId: pool.id, currentLiquidityUsd: pool.liquidityUsd, baselineLiquidityUsd: baselineById.get(pool.id)?.liquidityUsd ?? null, currentSharePct: current?.context?.totalLiquidityUsd && pool.liquidityUsd !== null ? pool.liquidityUsd / current.context.totalLiquidityUsd * 100 : null })) };
    }) as JsonRecord;
    if (item.name === "get_size_quote") {
      const walletResult = results.get_position as JsonRecord | undefined;
      const wallet = walletResult?.wallet as JsonRecord | undefined;
      const token = wallet?.token as NormalizedWalletToken | null | undefined;
      results.get_size_quote = await execute(item.name, { mint: rule.mint, walletAddress: String(position.wallet_address), amountRaw: token?.rawAmount || null }, async () => token ? jupiterQuote(env, rule.mint, token.rawAmount, String(position.wallet_address)) : { status: "unavailable", message: "The current wallet snapshot did not contain the monitored mint; exit value remains unknown." });
    }
    if (item.name === "get_transaction") results.get_transaction = await execute(item.name, { signature: String(position.signature), owner: String(position.wallet_address) }, async () => transactionAudit(env, String(position.signature), String(position.wallet_address)));
  }
  return { calls, results };
}

async function health(env: Env): Promise<JsonRecord> {
  const configured = {
    coingecko: Boolean(env.COINGECKO_PRO_API_KEY),
    helius: Boolean(env.HELIUS_API_KEY || env.MAINNET_RPC_URL),
    jupiter: Boolean(env.JUPITER_API_KEY),
    openai: Boolean(env.OPENAI_API_KEY),
    database: Boolean(env.DB),
  };
  return { service: "anchor-api", version: APP_VERSION, network: NETWORK, readOnly: true, quoteOnly: true, automatedTrading: false, configured, budgets: { globalPerHour: Number(env.GLOBAL_PROVIDER_BUDGET_PER_HOUR || "0"), coingeckoPerHour: providerLimit(env, "coingecko"), heliusPerHour: providerLimit(env, "helius"), jupiterPerHour: providerLimit(env, "jupiter"), openaiPerHour: providerLimit(env, "openai"), tokenPerHour: Number(env.GLOBAL_TOKEN_BUDGET_PER_HOUR || "0"), openAiTokenPerHour: Number(env.OPENAI_TOKEN_BUDGET_PER_HOUR || "0"), monetaryCentsPerHour: Number(env.GLOBAL_MONETARY_BUDGET_CENTS_PER_HOUR || "0"), zeroBudgetSafeguard: env.ZERO_BUDGET_MODE === "true" }, reducedDataMode: env.REDUCED_DATA_MODE === "true", analystAccessSunset: "2026-12-31", checkedAt: nowIso() };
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
  if (!challengeId || !validAddress(address) || !validSignature(signature)) return error("Challenge, address and a valid wallet signature are required.", 422, origin);
  const challenge = await env.DB.prepare("SELECT id, address, origin, message, expires_at, used_at FROM auth_challenges WHERE id = ?1").bind(challengeId).first<{ id: string; address: string; origin: string; message: string; expires_at: string; used_at: string | null }>();
  const requestOrigin = request.headers.get("origin") || env.APP_URL || "anchor";
  if (!challenge || challenge.used_at || challenge.address !== address || challenge.origin !== requestOrigin || Date.parse(challenge.expires_at) <= Date.now()) return error("Challenge is invalid, expired, already used or bound to another origin.", 401, origin);
  try {
    const publicKey = base58Decode(address);
    const signedMessage = base58Decode(signature);
    if (publicKey.byteLength !== 32 || signedMessage.byteLength !== 64) return error("Wallet signature length is invalid.", 401, origin);
    const key = await crypto.subtle.importKey("raw", asArrayBuffer(publicKey), { name: "Ed25519" }, false, ["verify"]);
    const verified = await crypto.subtle.verify("Ed25519", key, asArrayBuffer(signedMessage), asArrayBuffer(new TextEncoder().encode(challenge.message)));
    if (!verified) return error("Signature did not verify the challenge.", 401, origin);
  } catch {
    return error("Wallet signature verification is unavailable for this address or signature.", 400, origin);
  }
  const claimed = await env.DB.prepare("UPDATE auth_challenges SET used_at = ?1 WHERE id = ?2 AND used_at IS NULL AND expires_at > ?1 AND address = ?3 AND origin = ?4")
    .bind(nowIso(), challengeId, address, requestOrigin).run();
  if (!claimed.meta.changes) return error("Challenge is invalid, expired or already used.", 401, origin);
  const userId = id("user");
  const sessionId = id("session");
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id, wallet_address, created_at, updated_at) VALUES (?1, ?2, ?3, ?3) ON CONFLICT(wallet_address) DO UPDATE SET updated_at = excluded.updated_at").bind(userId, address, now),
  ]);
  const user = await env.DB.prepare("SELECT id FROM users WHERE wallet_address = ?1").bind(address).first<{ id: string }>();
  if (!user) return error("Could not create session.", 500, origin);
  await env.DB.prepare("INSERT INTO wallet_sessions (id, user_id, address, expires_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5)").bind(sessionId, user.id, address, new Date(Date.now() + 7 * 86400_000).toISOString(), now).run();
  const secure = new URL(request.url).protocol === "https:";
  return response({ authenticated: true, address, expiresAt: new Date(Date.now() + 7 * 86400_000).toISOString() }, 200, origin, { "set-cookie": sessionCookie(sessionId, secure) });
}

async function handleLogout({ request, env }: RequestContext, origin?: string): Promise<Response> {
  const token = getCookie(request, "anchor_session");
  if (token) await env.DB.prepare("UPDATE wallet_sessions SET revoked_at = ?1 WHERE id = ?2").bind(nowIso(), token).run();
  const secure = new URL(request.url).protocol === "https:";
  return response({ loggedOut: true }, 200, origin, { "set-cookie": "anchor_session=; HttpOnly; " + (secure ? "SameSite=None; Secure" : "SameSite=Lax") + "; Path=/; Max-Age=0; Priority=High" });
}

async function handleSession({ request, env }: RequestContext, origin?: string): Promise<Response> {
  const session = await sessionUser(request, env);
  return response({ authenticated: Boolean(session), address: session?.address || null }, 200, origin);
}

async function proposeRule(env: Env, positionId: string, sourceText: string, mint: string, poolId: string, market: JsonRecord): Promise<{ proposal: JsonRecord; model: string }> {
  const baseRule = {
    network: NETWORK,
    mint,
    metric: "selected_pool_liquidity_usd",
    poolIds: [poolId],
    lookbackHours: 24,
    baselineToleranceMinutes: 120,
    operator: "percent_change_below",
    thresholdPercent: -25,
    source: "coingecko_onchain_pool_snapshots",
    maxObservationAgeMinutes: 90,
    missingData: "UNKNOWN",
  };
  try {
    const generated = await openAiJson(env, "You propose a bounded monitoring rule for a read-only crypto evidence app. Return JSON only. The mint and exact pool are fixed by CoinGecko evidence. Only choose selected_pool_liquidity_usd, pool_trade_count, pool_volume_usd, selected_pool_share_pct or cross_pool_liquidity_usd. Threshold must be between -99.99 and 99.99. Missing data must be UNKNOWN. Do not invent pool IDs or measurements.", JSON.stringify({ sourceText, fixedMint: mint, verifiedPoolId: poolId, verifiedPool: poolForRule(market, poolId), crossPool: market.crossPool, baseRule }));
    const proposal = {
      ...baseRule,
      ...generated,
      mint,
      network: NETWORK,
      poolIds: [poolId],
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

async function handleTransaction({ request, env }: RequestContext, signature: string, origin?: string): Promise<Response> {
  try {
    const owner = new URL(request.url).searchParams.get("owner") || undefined;
    return response(await transactionAudit(env, signature, owner), 200, origin);
  } catch (cause) {
    return error(cause instanceof HttpError ? cause.message : cause instanceof Error ? cause.message : "Transaction data unavailable.", cause instanceof HttpError ? cause.status : 502, origin);
  }
}

async function handleQuote({ request, env }: RequestContext, origin?: string): Promise<Response> {
  const body = await bodyJson(request);
  const mint = body.mint;
  const amountRaw = body.amountRaw;
  const walletAddress = body.walletAddress;
  if (!validMint(mint) || !validAddress(walletAddress) || typeof amountRaw !== "string" || !/^[0-9]{1,30}$/.test(amountRaw) || BigInt(amountRaw) <= 0n) return error("A verified wallet, mint and positive raw base-unit amount are required.", 422, origin);
  try {
    const wallet = await walletSnapshot(env, walletAddress);
    const token = (wallet.tokens as NormalizedWalletToken[]).find((item) => item.mint === mint);
    if (!token || BigInt(token.rawAmount) < BigInt(amountRaw)) return error("The requested amount is not covered by the latest verified wallet snapshot.", 422, origin);
    const quote = await jupiterQuote(env, mint, amountRaw, walletAddress);
    await env.DB.prepare("INSERT INTO quote_snapshots (id, input_mint, output_mint, input_amount_raw, output_amount_raw, output_decimals, received_at, router, price_impact_pct, route_json, status, message, wallet_address, expires_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)")
      .bind(quote.id, quote.inputMint, quote.outputMint, quote.inputAmountRaw, quote.outputAmountRaw, quote.outputDecimals, quote.receivedAt, quote.router, quote.priceImpactPct, quote.routePlan ? JSON.stringify(quote.routePlan) : null, quote.status, quote.message, walletAddress, quote.expiresAt).run();
    return response({ quote, disclosure: "Jupiter quote-only estimate bound to this wallet, mint, raw amount and timestamp. It expires after 60 seconds; no transaction was built, signed or submitted.", reference: "CoinGecko remains the market-intelligence source." }, 200, origin);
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
  if (!await rateLimit(request, env, "proposal", Number(env.PROPOSAL_LIMIT_PER_HOUR || "3"), 3_600_000, session.userId)) return error("Proposal limit reached for this authenticated account. Try again later.", 429, origin);
  const position = await env.DB.prepare("SELECT id, mint, user_id FROM watched_positions WHERE id = ?1 AND user_id = ?2").bind(positionId, session.userId).first<{ id: string; mint: string; user_id: string }>();
  if (!position) return error("Position not found.", 404, origin);
  const body = await bodyJson(request);
  const sourceText = typeof body.sourceText === "string" ? body.sourceText.slice(0, 500) : "";
  const requestedPoolId = typeof body.poolId === "string" ? body.poolId : null;
  if (!sourceText) return error("Describe the reason you are monitoring.", 422, origin);
  const market = await marketSummary(env, position.mint);
  const verifiedPoolId = requestedPoolId || (Array.isArray(market.pools) && (market.pools[0] as JsonRecord | undefined)?.id ? String((market.pools[0] as JsonRecord).id) : null);
  if (!verifiedPoolId || !poolForRule(market, verifiedPoolId)) return error("Choose a pool returned by CoinGecko for this mint. Anchor will not monitor an unverified pool identity.", 422, origin);
  const result = await proposeRule(env, positionId, sourceText, position.mint, verifiedPoolId, market);
  const latest = await env.DB.prepare("SELECT COALESCE(MAX(version), 0) as version FROM rule_versions WHERE position_id = ?1").bind(positionId).first<{ version: number }>();
  const ruleId = id("rule");
  const now = nowIso();
  await env.DB.prepare("INSERT INTO rule_versions (id, position_id, version, definition_json, source_text, status, created_at) VALUES (?1, ?2, ?3, ?4, ?5, 'draft', ?6)")
    .bind(ruleId, positionId, Number(latest?.version || 0) + 1, JSON.stringify(result.proposal), sourceText, now).run();
  return response({ ruleId, positionId, sourceText, verifiedPoolId, market, ...result, approvalRequired: true }, 201, origin);
}

async function handleApprove({ request, env }: RequestContext, ruleId: string, origin?: string): Promise<Response> {
  const session = await sessionUser(request, env);
  if (!session) return error("A verified wallet session is required.", 401, origin);
  const draft = await env.DB.prepare("SELECT r.*, p.user_id FROM rule_versions r JOIN watched_positions p ON p.id = r.position_id WHERE r.id = ?1 AND p.user_id = ?2").bind(ruleId, session.userId).first<JsonRecord>();
  if (!draft) return error("Rule draft not found.", 404, origin);
  let parsed: unknown;
  try { parsed = JSON.parse(String(draft.definition_json)); RuleSchema.parse(parsed); } catch { return error("The rule draft failed schema validation and cannot be approved.", 422, origin); }
  const now = nowIso();
  const changed = await env.DB.prepare("UPDATE rule_versions SET status = 'approved', approved_at = ?1, next_check_at = ?1, recovery_state = 'idle' WHERE id = ?2 AND status = 'draft'").bind(now, ruleId).run();
  if (!changed.meta.changes) return error("Rule is no longer a draft.", 409, origin);
  await addTimeline(env, String(draft.position_id), "rule_approved", "Monitoring approved: " + plainRule(parsed as Rule), [], { ruleVersionId: ruleId, rule: parsed });
  return response({ approved: true, ruleVersionId: ruleId, approvedAt: now }, 200, origin);
}

async function handleRulePatch({ request, env }: RequestContext, ruleId: string, origin?: string): Promise<Response> {
  const session = await sessionUser(request, env);
  if (!session) return error("A verified wallet session is required.", 401, origin);
  const body = await bodyJson(request);
  const action = body.action;
  const status = action === "pause" ? "paused" : action === "resume" ? "approved" : null;
  if (!status) return error("Action must be pause or resume.", 422, origin);
  const row = await env.DB.prepare("SELECT r.id, r.position_id, r.status, p.status as position_status FROM rule_versions r JOIN watched_positions p ON p.id = r.position_id WHERE r.id = ?1 AND p.user_id = ?2").bind(ruleId, session.userId).first<{ id: string; position_id: string; status: string; position_status: string }>();
  if (!row) return error("Rule not found.", 404, origin);
  if (action === "pause" && row.status !== "approved") return error("Only an approved rule can be paused.", 409, origin);
  if (action === "resume" && row.status !== "paused") return error("Only a paused rule can be resumed.", 409, origin);
  if (action === "resume" && row.position_status !== "active") return error("Resume the position before resuming its rule.", 409, origin);
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare("UPDATE rule_versions SET status = ?1, next_check_at = CASE WHEN ?1 = 'approved' THEN ?2 ELSE NULL END, lease_holder = NULL, lease_expires_at = NULL WHERE id = ?3").bind(status, nowIso(), ruleId),
    env.DB.prepare("INSERT INTO audit_events (id, user_id, action, target_type, target_id, created_at, metadata_json) VALUES (?1, ?2, ?3, 'rule', ?4, ?5, ?6)").bind(id("audit"), session.userId, action, ruleId, now, JSON.stringify({ status })),
  ]);
  await addTimeline(env, row.position_id, "rule_" + action, "Rule " + action + " by the wallet owner.", [], { ruleId, status });
  return response({ ruleId, status }, 200, origin);
}

async function handleRuleDelete({ request, env }: RequestContext, ruleId: string, origin?: string): Promise<Response> {
  const session = await sessionUser(request, env);
  if (!session) return error("A verified wallet session is required.", 401, origin);
  const row = await env.DB.prepare("SELECT r.id, r.position_id, r.status FROM rule_versions r JOIN watched_positions p ON p.id = r.position_id WHERE r.id = ?1 AND p.user_id = ?2").bind(ruleId, session.userId).first<{ id: string; position_id: string; status: string }>();
  if (!row) return error("Rule not found.", 404, origin);
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO audit_events (id, user_id, action, target_type, target_id, created_at, metadata_json) VALUES (?1, ?2, 'rule_deleted', 'rule', ?3, ?4, ?5)").bind(id("audit"), session.userId, ruleId, now, JSON.stringify({ previousStatus: row.status })),
    env.DB.prepare("DELETE FROM rule_versions WHERE id = ?1").bind(ruleId),
  ]);
  await addTimeline(env, row.position_id, "rule_deleted", "Monitoring rule deleted by the wallet owner.", [], { ruleId, previousStatus: row.status });
  return response({ ruleId, deleted: true }, 200, origin);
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
  const rows = await env.DB.prepare("SELECT i.id, i.position_id, i.rule_version_id, i.state, i.first_triggered_at, i.last_updated_at, i.acknowledged_at, i.investigation_state, i.investigation_run_id, i.last_evaluation_json, p.mint, p.wallet_address, r.trigger as investigation_trigger, r.report_json, r.validation_json, r.tool_trace_json, r.started_at as investigation_started_at, r.completed_at as investigation_completed_at, r.status as investigation_status FROM incidents i JOIN watched_positions p ON p.id = i.position_id LEFT JOIN investigation_runs r ON r.id = (SELECT id FROM investigation_runs WHERE incident_id = i.id ORDER BY started_at DESC LIMIT 1) WHERE p.user_id = ?1 ORDER BY i.last_updated_at DESC LIMIT 50").bind(session.userId).all();
  const notifications = await env.DB.prepare("SELECT n.id, n.incident_id, n.kind, n.created_at, n.read_at, i.state, p.mint FROM notifications n LEFT JOIN incidents i ON i.id = n.incident_id LEFT JOIN watched_positions p ON p.id = i.position_id WHERE n.user_id = ?1 ORDER BY n.created_at DESC LIMIT 30").bind(session.userId).all();
  const unread = await env.DB.prepare("SELECT COUNT(*) as count FROM notifications WHERE user_id = ?1 AND read_at IS NULL").bind(session.userId).first<{ count: number }>();
  return response({ incidents: rows.results || [], notifications: notifications.results || [], unreadCount: Number(unread?.count || 0) }, 200, origin);
}

async function handleNotificationPatch({ request, env }: RequestContext, notificationId: string, origin?: string): Promise<Response> {
  const session = await sessionUser(request, env);
  if (!session) return error("A verified wallet session is required.", 401, origin);
  const body = await bodyJson(request);
  if (body.action !== "read") return error("Action must be read.", 422, origin);
  const changed = await env.DB.prepare("UPDATE notifications SET read_at = COALESCE(read_at, ?1) WHERE id = ?2 AND user_id = ?3").bind(nowIso(), notificationId, session.userId).run();
  if (!changed.meta.changes) return error("Notification not found.", 404, origin);
  return response({ notificationId, read: true }, 200, origin);
}

async function ownedPosition(env: Env, positionId: string, userId: string): Promise<JsonRecord | null> {
  return env.DB.prepare("SELECT id, user_id, wallet_address, mint, network, label, status, created_at, updated_at, last_attempted_at, last_success_at, next_check_at FROM watched_positions WHERE id = ?1 AND user_id = ?2")
    .bind(positionId, userId).first<JsonRecord>();
}

async function handlePositionDetail({ request, env }: RequestContext, positionId: string, origin?: string): Promise<Response> {
  const session = await sessionUser(request, env);
  if (!session) return error("A verified wallet session is required.", 401, origin);
  const position = await ownedPosition(env, positionId, session.userId);
  if (!position) return error("Position not found.", 404, origin);
  const [notes, rules, evaluations, timeline, scheduler] = await Promise.all([
    env.DB.prepare("SELECT id, text, created_at FROM thesis_notes WHERE position_id = ?1 ORDER BY created_at DESC").bind(positionId).all(),
    env.DB.prepare("SELECT id, version, definition_json, source_text, status, approved_at, created_at, next_check_at, last_attempted_at, last_success_at, failure_count, recovery_state FROM rule_versions WHERE position_id = ?1 ORDER BY version DESC").bind(positionId).all(),
    env.DB.prepare("SELECT id, rule_version_id, scheduler_run_id, state, reason, change_pct, baseline_observation_id, current_observation_id, baseline_value, current_value, baseline_observed_at, current_observed_at, coverage_status, pool_set_id, created_at FROM rule_evaluations WHERE position_id = ?1 ORDER BY created_at DESC LIMIT 100").bind(positionId).all(),
    env.DB.prepare("SELECT id, event_type, occurred_at, summary, evidence_ids_json, payload_json FROM timeline_events WHERE position_id = ?1 ORDER BY occurred_at DESC LIMIT 100").bind(positionId).all(),
    env.DB.prepare("SELECT id, trigger, status, started_at, heartbeat_at, completed_at, selected_count, completed_count, breached_count, failures_json, duration_ms, resource_json FROM scheduler_runs ORDER BY started_at DESC LIMIT 1").first<JsonRecord>(),
  ]);
  const cadenceMinutes = Math.max(1, Number(env.DEFAULT_MONITOR_INTERVAL_MINUTES || "30"));
  return response({
    position,
    thesis: notes.results || [],
    rules: (rules.results || []).map((row) => ({ ...row, definition: JSON.parse(String(row.definition_json)) })),
    evaluations: evaluations.results || [],
    monitoring: { cadenceMinutes, cadence: `Every ${cadenceMinutes} minutes when Cloudflare Cron is available`, baselinePolicy: "The selected historical window is matched to the approved metric and exact pool identity. If no fresh comparable observation exists, the result is UNKNOWN.", scheduler: scheduler || null },
    timeline: (timeline.results || []).map((row) => ({ ...row, evidenceIds: JSON.parse(String(row.evidence_ids_json)), payload: JSON.parse(String(row.payload_json)) })),
  }, 200, origin);
}

async function handlePositionPatch({ request, env }: RequestContext, positionId: string, origin?: string): Promise<Response> {
  const session = await sessionUser(request, env);
  if (!session) return error("A verified wallet session is required.", 401, origin);
  const position = await ownedPosition(env, positionId, session.userId);
  if (!position) return error("Position not found.", 404, origin);
  const body = await bodyJson(request);
  const action = body.action;
  if (action !== "pause" && action !== "resume") return error("Action must be pause or resume.", 422, origin);
  const currentStatus = String(position.status);
  if (action === "pause" && currentStatus !== "active") return error("Only an active position can be paused.", 409, origin);
  if (action === "resume" && currentStatus !== "paused") return error("Only a paused position can be resumed.", 409, origin);
  const status = action === "pause" ? "paused" : "active";
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare("UPDATE watched_positions SET status = ?1, next_check_at = ?2, updated_at = ?3 WHERE id = ?4").bind(status, action === "pause" ? null : now, now, positionId),
    env.DB.prepare("INSERT INTO audit_events (id, user_id, action, target_type, target_id, created_at, metadata_json) VALUES (?1, ?2, ?3, 'position', ?4, ?5, ?6)").bind(id("audit"), session.userId, action, positionId, now, JSON.stringify({ status })),
  ]);
  await addTimeline(env, positionId, action === "pause" ? "monitoring_paused" : "monitoring_resumed", action === "pause" ? "Monitoring paused by the wallet owner." : "Monitoring resumed by the wallet owner.", [], { status });
  return response({ positionId, status }, 200, origin);
}

async function handlePositionDelete({ request, env }: RequestContext, positionId: string, origin?: string): Promise<Response> {
  const session = await sessionUser(request, env);
  if (!session) return error("A verified wallet session is required.", 401, origin);
  const position = await ownedPosition(env, positionId, session.userId);
  if (!position) return error("Position not found.", 404, origin);
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO audit_events (id, user_id, action, target_type, target_id, created_at, metadata_json) VALUES (?1, ?2, 'position_deleted', 'position', ?3, ?4, ?5)").bind(id("audit"), session.userId, positionId, now, JSON.stringify({ mint: position.mint })),
    env.DB.prepare("DELETE FROM watched_positions WHERE id = ?1 AND user_id = ?2").bind(positionId, session.userId),
  ]);
  return response({ positionId, deleted: true }, 200, origin);
}

async function handlePositionExport({ request, env }: RequestContext, positionId: string, origin?: string): Promise<Response> {
  const session = await sessionUser(request, env);
  if (!session) return error("A verified wallet session is required.", 401, origin);
  const position = await ownedPosition(env, positionId, session.userId);
  if (!position) return error("Position not found.", 404, origin);
  const [thesis, rules, evaluations, observations, incidents, timelines] = await Promise.all([
    env.DB.prepare("SELECT id, text, created_at FROM thesis_notes WHERE position_id = ?1").bind(positionId).all(),
    env.DB.prepare("SELECT id, version, definition_json, source_text, status, approved_at, created_at FROM rule_versions WHERE position_id = ?1").bind(positionId).all(),
    env.DB.prepare("SELECT * FROM rule_evaluations WHERE position_id = ?1 ORDER BY created_at ASC").bind(positionId).all(),
    env.DB.prepare("SELECT id, source, metric, mint, pool_id, value, unit, observed_at, received_at, provenance, status, raw_json FROM observations WHERE position_id = ?1 ORDER BY received_at ASC").bind(positionId).all(),
    env.DB.prepare("SELECT * FROM incidents WHERE position_id = ?1 ORDER BY last_updated_at ASC").bind(positionId).all(),
    env.DB.prepare("SELECT * FROM timeline_events WHERE position_id = ?1 ORDER BY occurred_at ASC").bind(positionId).all(),
  ]);
  return response({ exportedAt: nowIso(), disclosure: "Private Anchor records only; public blockchain data remains external and cannot be deleted by Anchor.", position, thesis: thesis.results || [], rules: rules.results || [], evaluations: evaluations.results || [], observations: observations.results || [], incidents: incidents.results || [], timeline: timelines.results || [] }, 200, origin, { "content-disposition": "attachment; filename=anchor-position-export.json" });
}

async function handleIncidentPatch({ request, env }: RequestContext, incidentId: string, origin?: string): Promise<Response> {
  const session = await sessionUser(request, env);
  if (!session) return error("A verified wallet session is required.", 401, origin);
  const body = await bodyJson(request);
  const action = body.action;
  const state = action === "acknowledge" ? "acknowledged" : action === "resolve" ? "resolved" : action === "reopen" ? "open" : null;
  if (!state) return error("Action must be acknowledge, resolve or reopen.", 422, origin);
  const incident = await env.DB.prepare("SELECT i.id, i.position_id FROM incidents i JOIN watched_positions p ON p.id = i.position_id WHERE i.id = ?1 AND p.user_id = ?2").bind(incidentId, session.userId).first<{ id: string; position_id: string }>();
  if (!incident) return error("Incident not found.", 404, origin);
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare("UPDATE incidents SET state = ?1, acknowledged_at = CASE WHEN ?1 = 'acknowledged' THEN ?2 ELSE acknowledged_at END, resolved_at = CASE WHEN ?1 = 'resolved' THEN ?2 ELSE resolved_at END, last_updated_at = ?2 WHERE id = ?3").bind(state, now, incidentId),
    env.DB.prepare("INSERT INTO timeline_events (id, position_id, event_type, occurred_at, summary, evidence_ids_json, payload_json) VALUES (?1, ?2, ?3, ?4, ?5, '[]', ?6)").bind(id("event"), incident.position_id, "incident_" + action, now, "Incident " + action + " by the wallet owner.", JSON.stringify({ incidentId, state })),
  ]);
  return response({ incidentId, state }, 200, origin);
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

async function storeRuleEvaluation(env: Env, positionId: string, ruleVersionId: string, schedulerRunId: string, evaluation: { state: "MET" | "BREACHED" | "UNKNOWN"; changePct: number | null; reason: string }, baseline: Observation | null, current: Observation): Promise<void> {
  await env.DB.prepare("INSERT INTO rule_evaluations (id, position_id, rule_version_id, scheduler_run_id, state, reason, change_pct, baseline_observation_id, current_observation_id, baseline_value, current_value, baseline_observed_at, current_observed_at, coverage_status, pool_set_id, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)")
    .bind(id("evaluation"), positionId, ruleVersionId, schedulerRunId, evaluation.state, evaluation.reason, evaluation.changePct, baseline?.id || null, current.id, baseline?.value ?? null, current.value, baseline?.observedAt || null, current.observedAt, current.context?.coverageStatus || baseline?.context?.coverageStatus || "unavailable", current.context?.poolSetId || baseline?.context?.poolSetId || null, current.receivedAt).run();
}

async function investigate(env: Env, incidentId: string, position: JsonRecord, rule: Rule, observations: Observation[], trigger: string, expectedState: "MET" | "BREACHED" | "UNKNOWN" = "BREACHED", leaseGuard?: LeaseGuard): Promise<{ report: Report; runId: string; model: string; validated: boolean; toolCalls: AgentToolCall[] }> {
  const runId = id("run");
  const startedAt = nowIso();
  const model = env.LLM_MODEL || "gpt-4o-mini";
  let report: Report;
  let status = "deterministic";
  let validation: JsonRecord = { ok: true, mode: "deterministic" };
  const toolRun = await runAgentTools(env, position, rule, observations, leaseGuard);
  const deterministicFacts: JsonRecord[] = observations.filter((item) => item.value !== null).map((item) => ({ kind: "value", observationId: item.id, value: item.value, unit: item.unit }));
  if (observations.length > 1 && observations[0].value !== null && observations.at(-1)?.value !== null) {
    deterministicFacts.push({ kind: "percent_change", fromObservationId: observations[0].id, toObservationId: observations.at(-1)?.id || null, value: percentChange(observations.at(-1)?.value ?? null, observations[0].value), unit: "%" });
  }
  const input = JSON.stringify({
    incidentId,
    approvedRule: rule,
    observations,
    deterministicEvaluation: {
      ruleState: expectedState,
      currentObservationId: observations.at(-1)?.id || null,
      baselineObservationId: observations.length > 1 ? observations[0].id : null,
      facts: deterministicFacts,
      instruction: "The engine already evaluated this state. Copy ruleState exactly; do not recalculate or reinterpret it."
    },
    toolResults: toolRun.results,
    instruction: "Use only these tool results and deterministicEvaluation.facts. Numeric claims must cite the supplied observation IDs. Copy fact values exactly; do not calculate or round a new percentage. Do not claim causality, ownership or execution."
  });
  try {
    await leaseGuard?.();
    const generated = await openAiJson(env, investigationSystemPrompt(), input, INVESTIGATION_RESPONSE_FORMAT);
    report = validateInvestigation(generated, observations, { incidentId, expectedState, rule, current: observations[observations.length - 1] || null, baseline: observations.length > 1 ? observations[0] : null });
    await leaseGuard?.();
    status = "validated";
    validation = { ok: true, mode: "openai", schemaVersion: "anchor.report.v1" };
  } catch (cause) {
    if (cause instanceof LeaseLostError) throw cause;
    report = deterministicReport(incidentId, rule, expectedState, observations, ["OpenAI investigation unavailable or output failed validation.", "The cited market change does not establish causality, ownership or execution."]);
    validation = { ok: false, mode: "deterministic-fallback", reason: cause instanceof Error ? cause.message : "unknown" };
  }
  const runCompletedAt = nowIso();
  const runStatements = [env.DB.prepare("INSERT INTO investigation_runs (id, incident_id, trigger, status, tool_trace_json, report_json, validation_json, model, started_at, completed_at, attempt) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, COALESCE((SELECT MAX(attempt) + 1 FROM investigation_runs WHERE incident_id = ?2), 1))")
    .bind(runId, incidentId, trigger, status, JSON.stringify({ plan: toolRun.results.toolPlan, calls: toolRun.calls, observationIds: observations.map((item) => item.id) }), JSON.stringify(report), JSON.stringify(validation), model, startedAt, runCompletedAt)];
  for (const [index, claim] of report.claims.entries()) for (const observationId of claim.observationIds) runStatements.push(env.DB.prepare("INSERT INTO claim_evidence (id, run_id, claim_index, observation_id) VALUES (?1, ?2, ?3, ?4)").bind(id("claim"), runId, index, observationId));
  await env.DB.batch(runStatements);
  return { report, runId, model, validated: status === "validated", toolCalls: toolRun.calls };
}

function metricUnit(metric: Rule["metric"]): string {
  return metric === "pool_trade_count" ? "trades" : metric === "selected_pool_share_pct" ? "%" : "USD";
}

async function monitor(env: Env, trigger: string): Promise<JsonRecord> {
  const runId = id("scheduler");
  const holder = id("lease");
  const startedAt = nowIso();
  await env.DB.prepare("INSERT INTO scheduler_runs (id, trigger, status, started_at, heartbeat_at) VALUES (?1, ?2, 'running', ?3, ?3)").bind(runId, trigger, startedAt).run();
  const leaseUntil = new Date(Date.now() + 45_000).toISOString();
  const lease = await env.DB.prepare("INSERT INTO scheduler_leases (name, holder, expires_at, acquired_at) VALUES ('global', ?1, ?2, ?3) ON CONFLICT(name) DO UPDATE SET holder = excluded.holder, expires_at = excluded.expires_at, acquired_at = excluded.acquired_at WHERE scheduler_leases.expires_at < ?3")
    .bind(holder, leaseUntil, startedAt).run();
  if (!lease.meta.changes) {
    await env.DB.prepare("UPDATE scheduler_runs SET status = 'skipped', completed_at = ?1, heartbeat_at = ?1 WHERE id = ?2").bind(nowIso(), runId).run();
    return { runId, trigger, status: "skipped", reason: "another scheduler lease is active", at: startedAt };
  }
  const rows = await env.DB.prepare("SELECT p.id, p.user_id, p.wallet_address, p.mint, p.label, p.status, r.id as rule_id, r.definition_json, r.next_check_at FROM watched_positions p JOIN rule_versions r ON r.position_id = p.id AND r.status = 'approved' WHERE p.status = 'active' AND (r.next_check_at IS NULL OR r.next_check_at <= ?1) ORDER BY r.next_check_at LIMIT 20").bind(startedAt).all();
  let completed = 0;
  let breached = 0;
  const failures: string[] = [];
  let estimatedD1Queries = 2;
  let estimatedProviderRequests = 0;
  const monitorStartedMs = Date.now();
  const renew = async (ruleId?: string): Promise<void> => {
    const heartbeat = nowIso();
    const statements = [env.DB.prepare("UPDATE scheduler_leases SET expires_at = ?1 WHERE name = 'global' AND holder = ?2 AND expires_at > ?3").bind(new Date(Date.now() + 45_000).toISOString(), holder, heartbeat)];
    if (ruleId) statements.push(env.DB.prepare("UPDATE rule_versions SET lease_expires_at = ?1 WHERE id = ?2 AND lease_holder = ?3 AND lease_expires_at > ?4").bind(new Date(Date.now() + 45_000).toISOString(), ruleId, holder, heartbeat));
    statements.push(env.DB.prepare("UPDATE scheduler_runs SET heartbeat_at = ?1 WHERE id = ?2").bind(heartbeat, runId));
    const results = await env.DB.batch(statements);
    estimatedD1Queries += statements.length;
    if (!results[0]?.meta.changes || (ruleId && !results[1]?.meta.changes)) throw new LeaseLostError();
  };
  try {
    for (const row of rows.results || []) {
      const positionId = String(row.id);
      const ruleId = String(row.rule_id);
      const rule = RuleSchema.parse(JSON.parse(String(row.definition_json)));
      const attempt = nowIso();
      const claimed = await env.DB.prepare("UPDATE rule_versions SET lease_holder = ?1, lease_expires_at = ?2, last_attempted_at = ?3 WHERE id = ?4 AND status = 'approved' AND (lease_expires_at IS NULL OR lease_expires_at < ?3)").bind(holder, new Date(Date.now() + 45_000).toISOString(), attempt, ruleId).run();
      if (!claimed.meta.changes) continue;
      await env.DB.prepare("UPDATE watched_positions SET last_attempted_at = ?1 WHERE id = ?2").bind(attempt, positionId).run();
      try {
        const renewRule = () => renew(ruleId);
        await renewRule();
        const market = await marketSummary(env, rule.mint, rule.poolIds);
        estimatedProviderRequests += 1 + (Array.isArray(market.pools) ? market.pools.length : 0);
        const pool = poolForRule(market, rule.poolIds[0]);
        const value = marketMetricValue(rule, market, pool);
        const observedAt = typeof pool?.observedAt === "string" ? pool.observedAt : attempt;
        const current: Observation = {
          id: id("obs"), source: "coingecko", metric: rule.metric, mint: rule.mint, poolId: rule.poolIds[0] || null, value,
          unit: metricUnit(rule.metric), observedAt, receivedAt: attempt,
          provenance: "CoinGecko Onchain pool snapshot; exact pool relationship identity; Market data by CoinGecko",
          status: value === null ? "unavailable" : "live", context: marketContext(market),
        };
        await storeObservation(env, positionId, current);
        await renewRule();
        const targetAt = new Date(Date.parse(current.observedAt) - rule.lookbackHours * 3_600_000);
        const toleranceMs = (rule.baselineToleranceMinutes || 120) * 60_000;
        const lowerAt = new Date(targetAt.getTime() - toleranceMs).toISOString();
        const upperAt = new Date(targetAt.getTime() + toleranceMs).toISOString();
        const previousRows = await env.DB.prepare("SELECT raw_json FROM observations WHERE position_id = ?1 AND metric = ?2 AND pool_id = ?3 AND id != ?4 AND status != 'unavailable' AND observed_at BETWEEN ?5 AND ?6 ORDER BY ABS(julianday(observed_at) - julianday(?7)) ASC")
          .bind(positionId, rule.metric, rule.poolIds[0], current.id, lowerAt, upperAt, targetAt.toISOString()).all();
        const candidates = (previousRows.results || []).flatMap((item) => { try { return [JSON.parse(String(item.raw_json)) as Observation]; } catch { return []; } });
        const previous = selectBaseline(rule, current, candidates, Date.parse(attempt));
        const evaluation = evaluateRule(rule, current, previous, Date.parse(attempt));
        await storeRuleEvaluation(env, positionId, ruleId, runId, evaluation, previous, current);
        const windowStart = new Date(Math.floor(Date.parse(current.observedAt) / (rule.lookbackHours * 3_600_000)) * rule.lookbackHours * 3_600_000).toISOString();
        const dedupeKey = positionId + ":" + String(row.rule_id) + ":" + windowStart;
        if (evaluation.state === "BREACHED") {
          breached++;
          const existing = await env.DB.prepare("SELECT id, state, investigation_state FROM incidents WHERE dedupe_key = ?1").bind(dedupeKey).first<{ id: string; state: string; investigation_state: string }>();
          const incidentId = existing?.id || id("incident");
          const firstOccurrence = !existing || existing.state === "resolved";
          const observations = previous ? [previous, current] : [current];
          const evaluationJson = JSON.stringify({ observationIds: observations.map((item) => item.id), observations, changePct: evaluation.changePct, ruleState: evaluation.state });
          const incidentStatements = [
            env.DB.prepare("INSERT INTO incidents (id, position_id, rule_version_id, dedupe_key, state, first_triggered_at, last_updated_at, investigation_state, last_evaluation_json, recovery_at) VALUES (?1, ?2, ?3, ?4, 'open', ?5, ?5, 'pending', ?6, ?5) ON CONFLICT(dedupe_key) DO UPDATE SET state = 'open', last_updated_at = excluded.last_updated_at, last_evaluation_json = excluded.last_evaluation_json, investigation_state = CASE WHEN incidents.investigation_state = 'completed' AND incidents.state != 'resolved' THEN incidents.investigation_state ELSE 'pending' END, recovery_at = excluded.recovery_at").bind(incidentId, positionId, ruleId, dedupeKey, attempt, evaluationJson),
          ];
          if (firstOccurrence) {
            incidentStatements.push(env.DB.prepare("INSERT INTO notifications (id, user_id, incident_id, kind, created_at) VALUES (?1, ?2, ?3, 'incident', ?4)").bind(id("notification"), String(row.user_id), incidentId, attempt));
            incidentStatements.push(env.DB.prepare("INSERT INTO timeline_events (id, position_id, event_type, occurred_at, summary, evidence_ids_json, payload_json) VALUES (?1, ?2, 'condition_triggered', ?3, ?4, ?5, ?6)").bind(id("event"), positionId, attempt, "CoinGecko evidence crossed the approved boundary: " + evaluation.reason, JSON.stringify([current.id]), JSON.stringify({ observation: current, baseline: previous, changePct: evaluation.changePct, ruleState: evaluation.state, evidenceMode: "live" })));
          }
          await env.DB.batch(incidentStatements);
          if (firstOccurrence || existing?.investigation_state === "failed" || existing?.investigation_state === "pending") {
            const investigationClaim = await env.DB.prepare("UPDATE incidents SET investigation_lease_holder = ?1, investigation_lease_expires_at = ?2 WHERE id = ?3 AND investigation_state = 'pending' AND (investigation_lease_expires_at IS NULL OR investigation_lease_expires_at < ?4)").bind(holder, new Date(Date.now() + 45_000).toISOString(), incidentId, nowIso()).run();
            if (!investigationClaim.meta.changes) throw new LeaseLostError();
            try {
              const investigation = await investigate(env, incidentId, row as JsonRecord, rule, observations, trigger, evaluation.state, renewRule);
              await env.DB.batch([
                env.DB.prepare("UPDATE incidents SET investigation_state = 'completed', investigation_run_id = ?1, recovery_at = NULL, investigation_lease_holder = NULL, investigation_lease_expires_at = NULL, last_updated_at = ?2 WHERE id = ?3 AND investigation_lease_holder = ?4").bind(investigation.runId, nowIso(), incidentId, holder),
                env.DB.prepare("INSERT INTO timeline_events (id, position_id, event_type, occurred_at, summary, evidence_ids_json, payload_json) VALUES (?1, ?2, 'agent_investigated', ?3, ?4, ?5, ?6)").bind(id("event"), positionId, nowIso(), investigation.validated ? "OpenAI report validated against persisted observations and executed adaptive tool traces." : "Deterministic fact-only report persisted after validation fallback.", JSON.stringify(observations.map((item) => item.id)), JSON.stringify({ incidentId, runId: investigation.runId, report: investigation.report, model: investigation.model, toolCalls: investigation.toolCalls, evidenceMode: "live" })),
              ]);
            } catch (cause) {
              const recoveryAt = new Date(Date.now() + 10 * 60_000).toISOString();
              await env.DB.batch([
                env.DB.prepare("UPDATE incidents SET investigation_state = 'failed', recovery_at = ?1, investigation_lease_holder = NULL, investigation_lease_expires_at = NULL, last_updated_at = ?2 WHERE id = ?3 AND investigation_lease_holder = ?4").bind(recoveryAt, nowIso(), incidentId, holder),
                env.DB.prepare("INSERT INTO timeline_events (id, position_id, event_type, occurred_at, summary, evidence_ids_json, payload_json) VALUES (?1, ?2, 'agent_investigation_failed', ?3, 'Investigation will be retried by the unattended scheduler.', ?4, ?5)").bind(id("event"), positionId, nowIso(), JSON.stringify(observations.map((item) => item.id)), JSON.stringify({ incidentId, error: cause instanceof Error ? cause.message : "unknown", recoveryAt, evidenceMode: "live" })),
              ]);
            }
          }
        }
        const nextCheck = new Date(Date.now() + Number(env.DEFAULT_MONITOR_INTERVAL_MINUTES || "30") * 60_000).toISOString();
        await env.DB.batch([
          env.DB.prepare("UPDATE rule_versions SET last_success_at = ?1, next_check_at = ?2, failure_count = 0, recovery_state = 'idle', lease_holder = NULL, lease_expires_at = NULL WHERE id = ?3 AND lease_holder = ?4").bind(attempt, nextCheck, ruleId, holder),
          env.DB.prepare("UPDATE watched_positions SET last_success_at = ?1, next_check_at = CASE WHEN next_check_at IS NULL OR next_check_at > ?2 THEN ?2 ELSE next_check_at END, updated_at = ?1 WHERE id = ?3").bind(attempt, nextCheck, positionId),
        ]);
        completed++;
      } catch (cause) {
        failures.push(ruleId + ": " + (cause instanceof Error ? cause.message : "unknown"));
        const retryAt = new Date(Date.now() + 10 * 60_000).toISOString();
        await env.DB.batch([
          env.DB.prepare("UPDATE rule_versions SET next_check_at = ?1, failure_count = failure_count + 1, recovery_state = 'retrying', lease_holder = NULL, lease_expires_at = NULL WHERE id = ?2 AND lease_holder = ?3").bind(retryAt, ruleId, holder),
          env.DB.prepare("UPDATE watched_positions SET next_check_at = ?1, updated_at = ?2 WHERE id = ?3").bind(retryAt, attempt, positionId),
        ]);
      }
      await renew();
    }
    const recoveryRows = await env.DB.prepare("SELECT i.id as incident_id, i.position_id, i.rule_version_id, i.last_evaluation_json, p.wallet_address, p.mint, p.label, r.definition_json FROM incidents i JOIN watched_positions p ON p.id = i.position_id JOIN rule_versions r ON r.id = i.rule_version_id WHERE p.status = 'active' AND i.investigation_state IN ('pending', 'failed') AND (i.recovery_at IS NULL OR i.recovery_at <= ?1) LIMIT 20").bind(startedAt).all();
    for (const row of recoveryRows.results || []) {
      try {
        const evaluation = JSON.parse(String(row.last_evaluation_json || "{}")) as JsonRecord;
        const storedObservations = Array.isArray(evaluation.observations) ? evaluation.observations as Observation[] : [];
        const recoveryRule = RuleSchema.parse(JSON.parse(String(row.definition_json)));
        if (!storedObservations.length) throw new Error("No persisted evidence remains for recovery.");
        const recoveryClaim = await env.DB.prepare("UPDATE incidents SET investigation_lease_holder = ?1, investigation_lease_expires_at = ?2 WHERE id = ?3 AND investigation_state IN ('pending', 'failed') AND (investigation_lease_expires_at IS NULL OR investigation_lease_expires_at < ?4)").bind(holder, new Date(Date.now() + 45_000).toISOString(), String(row.incident_id), nowIso()).run();
        if (!recoveryClaim.meta.changes) continue;
        const recoveryGuard = () => renew();
        const recovery = await investigate(env, String(row.incident_id), row as JsonRecord, recoveryRule, storedObservations, "scheduler-recovery", evaluation.ruleState === "MET" || evaluation.ruleState === "UNKNOWN" ? evaluation.ruleState : "BREACHED", recoveryGuard);
        await env.DB.batch([
          env.DB.prepare("UPDATE incidents SET investigation_state = 'completed', investigation_run_id = ?1, recovery_at = NULL, investigation_lease_holder = NULL, investigation_lease_expires_at = NULL, last_updated_at = ?2 WHERE id = ?3 AND investigation_lease_holder = ?4").bind(recovery.runId, nowIso(), String(row.incident_id), holder),
          env.DB.prepare("INSERT INTO timeline_events (id, position_id, event_type, occurred_at, summary, evidence_ids_json, payload_json) VALUES (?1, ?2, 'agent_investigated', ?3, 'Recovered investigation completed from persisted evidence.', ?4, ?5)").bind(id("event"), String(row.position_id), nowIso(), JSON.stringify(storedObservations.map((item) => item.id)), JSON.stringify({ incidentId: row.incident_id, runId: recovery.runId, report: recovery.report, evidenceMode: "live-recovery" })),
        ]);
      } catch (cause) {
        await env.DB.prepare("UPDATE incidents SET investigation_state = 'failed', recovery_at = ?1, investigation_lease_holder = NULL, investigation_lease_expires_at = NULL, last_updated_at = ?2 WHERE id = ?3 AND investigation_lease_holder = ?4").bind(new Date(Date.now() + 10 * 60_000).toISOString(), nowIso(), String(row.incident_id), holder).run();
        failures.push(String(row.incident_id) + ": recovery " + (cause instanceof Error ? cause.message : "unknown"));
      }
      await renew();
    }
  } finally {
    const completedAt = nowIso();
    const durationMs = Date.now() - monitorStartedMs;
    const resourceJson = JSON.stringify({ wallClockMs: durationMs, d1QueriesEstimated: estimatedD1Queries, providerRequestsEstimated: estimatedProviderRequests, cpuBudgetMs: Number(env.WORKER_CPU_BUDGET_MS || "30000"), measurement: "bounded scheduler instrumentation; Cloudflare observability remains the authoritative CPU meter" });
    await env.DB.prepare("UPDATE scheduler_leases SET expires_at = ?1 WHERE name = 'global' AND holder = ?2").bind(completedAt, holder).run();
    await env.DB.prepare("UPDATE scheduler_runs SET status = ?1, selected_count = ?2, completed_count = ?3, breached_count = ?4, failures_json = ?5, completed_at = ?6, heartbeat_at = ?6, duration_ms = ?7, resource_json = ?8 WHERE id = ?9")
      .bind(failures.length ? "completed_with_failures" : "completed", rows.results?.length || 0, completed, breached, JSON.stringify(failures), completedAt, durationMs, resourceJson, runId).run();
  }
  return { runId, trigger, status: failures.length ? "completed_with_failures" : "completed", at: startedAt, selected: rows.results?.length || 0, completed, breached, failures, resources: { wallClockMs: Date.now() - monitorStartedMs, d1QueriesEstimated: estimatedD1Queries, providerRequestsEstimated: estimatedProviderRequests } };
}

async function route(context: RequestContext): Promise<Response> {
  const { request, env } = context;
  const url = new URL(request.url);
  const origin = request.headers.get("origin") || undefined;
  if (request.method === "OPTIONS") {
    if (origin && !origins(env).has(origin)) return new Response(null, { status: 403 });
    return new Response(null, { status: 204, headers: { "access-control-allow-origin": origin || "*", "access-control-allow-credentials": "true", "access-control-allow-headers": "content-type, x-anchor-cron-secret", "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS", "access-control-max-age": "600" } });
  }
  if (!isSameOrigin(request, env)) return error("Origin is not allowed.", 403, origin);
  try {
    if (url.pathname === "/v1/health" && request.method === "GET") return response(await health(env), 200, origin);
    const walletMatch = url.pathname.match(/^\/v1\/wallet\/([^/]+)$/);
    if (walletMatch && request.method === "GET") {
      if (!await rateLimit(request, env, "wallet", 30, 60_000)) return error("Wallet lookup rate limit reached. Try again shortly.", 429, origin);
      return await handleWallet(context, decodeURIComponent(walletMatch[1]), origin);
    }
    const transactionMatch = url.pathname.match(/^\/v1\/transactions\/([^/]+)$/);
    if (transactionMatch && request.method === "GET") {
      if (!await rateLimit(request, env, "transaction", 30, 60_000)) return error("Transaction lookup rate limit reached. Try again shortly.", 429, origin);
      return await handleTransaction(context, decodeURIComponent(transactionMatch[1]), origin);
    }
    const marketMatch = url.pathname.match(/^\/v1\/market\/([^/]+)$/);
    if (marketMatch && request.method === "GET") {
      const mint = decodeURIComponent(marketMatch[1]);
      if (!validMint(mint)) return error("Invalid mint.", 422, origin);
      if (!await rateLimit(request, env, "market", 30, 60_000)) return error("Market lookup rate limit reached. Try again shortly.", 429, origin);
      try { return response(await marketSummary(env, mint), 200, origin); } catch (cause) { return error(cause instanceof Error ? cause.message : "Market data unavailable.", 502, origin); }
    }
    if (url.pathname === "/v1/auth/challenge" && request.method === "POST") {
      if (!await rateLimit(request, env, "auth-challenge", 10, 5 * 60_000)) return error("Authentication rate limit reached. Try again shortly.", 429, origin);
      return await handleChallenge(context, origin);
    }
    if (url.pathname === "/v1/auth/verify" && request.method === "POST") {
      if (!await rateLimit(request, env, "auth-verify", 10, 5 * 60_000)) return error("Authentication rate limit reached. Try again shortly.", 429, origin);
      return await handleVerify(context, origin);
    }
    if (url.pathname === "/v1/auth/logout" && request.method === "POST") return await handleLogout(context, origin);
    if (url.pathname === "/v1/auth/session" && request.method === "GET") return await handleSession(context, origin);
    if (url.pathname === "/v1/positions" && (request.method === "GET" || request.method === "POST")) return await handlePositions(context, origin);
    const positionExactMatch = url.pathname.match(/^\/v1\/positions\/([^/]+)$/);
    if (positionExactMatch && request.method === "GET") return await handlePositionDetail(context, decodeURIComponent(positionExactMatch[1]), origin);
    if (positionExactMatch && request.method === "PATCH") return await handlePositionPatch(context, decodeURIComponent(positionExactMatch[1]), origin);
    if (positionExactMatch && request.method === "DELETE") return await handlePositionDelete(context, decodeURIComponent(positionExactMatch[1]), origin);
    const exportMatch = url.pathname.match(/^\/v1\/positions\/([^/]+)\/export$/);
    if (exportMatch && request.method === "GET") return await handlePositionExport(context, decodeURIComponent(exportMatch[1]), origin);
    const proposeMatch = url.pathname.match(/^\/v1\/positions\/([^/]+)\/rules\/propose$/);
    if (proposeMatch && request.method === "POST") return await handlePropose(context, decodeURIComponent(proposeMatch[1]), origin);
    const approveMatch = url.pathname.match(/^\/v1\/rules\/([^/]+)\/approve$/);
    if (approveMatch && request.method === "POST") return await handleApprove(context, decodeURIComponent(approveMatch[1]), origin);
    const rulePatchMatch = url.pathname.match(/^\/v1\/rules\/([^/]+)$/);
    if (rulePatchMatch && request.method === "PATCH") return await handleRulePatch(context, decodeURIComponent(rulePatchMatch[1]), origin);
    if (rulePatchMatch && request.method === "DELETE") return await handleRuleDelete(context, decodeURIComponent(rulePatchMatch[1]), origin);
    const timelineMatch = url.pathname.match(/^\/v1\/timeline\/([^/]+)$/);
    if (timelineMatch && request.method === "GET") return await handleTimeline(context, decodeURIComponent(timelineMatch[1]), origin);
    if (url.pathname === "/v1/incidents" && request.method === "GET") return await handleIncidents(context, origin);
    const notificationMatch = url.pathname.match(/^\/v1\/notifications\/([^/]+)$/);
    if (notificationMatch && request.method === "PATCH") return await handleNotificationPatch(context, decodeURIComponent(notificationMatch[1]), origin);
    const incidentPatchMatch = url.pathname.match(/^\/v1\/incidents\/([^/]+)$/);
    if (incidentPatchMatch && request.method === "PATCH") return await handleIncidentPatch(context, decodeURIComponent(incidentPatchMatch[1]), origin);
    if (url.pathname === "/v1/quotes/estimate" && request.method === "POST") {
      if (!await rateLimit(request, env, "quote", 30, 60_000)) return error("Quote rate limit reached. Try again shortly.", 429, origin);
      return await handleQuote(context, origin);
    }
    if (url.pathname === "/internal/monitor" && request.method === "POST") {
      const expected = env.INTERNAL_CRON_SECRET;
      if (!expected || request.headers.get("x-anchor-cron-secret") !== expected) return error("Not authorized.", 401, origin);
      return response(await monitor(env, "manual-internal"), 200, origin);
    }
    return error("Not found.", 404, origin);
  } catch (cause) {
    if (cause instanceof HttpError) return error(cause.message, cause.status, origin);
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
