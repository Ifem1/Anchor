import { generateKeyPairSync, sign } from "node:crypto";
import { ProxyAgent, setGlobalDispatcher } from "undici";

const api = process.env.ANCHOR_API_URL || "https://anchor-api.anchor-lifecycle.workers.dev";
const appOrigin = process.env.ANCHOR_APP_URL || "https://anchor-solana-agent.vercel.app";
const mint = "So11111111111111111111111111111111111111112";
const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

if (process.env.HTTPS_PROXY || process.env.HTTP_PROXY) setGlobalDispatcher(new ProxyAgent(process.env.HTTPS_PROXY || process.env.HTTP_PROXY));

function base58Encode(value) {
  if (!value.length) return "";
  const digits = [0];
  for (const byte of value) {
    let carry = byte;
    for (let i = 0; i < digits.length; i++) {
      const next = digits[i] * 256 + carry;
      digits[i] = next % 58;
      carry = Math.floor(next / 58);
    }
    while (carry) { digits.push(carry % 58); carry = Math.floor(carry / 58); }
  }
  for (const byte of value) if (byte === 0) digits.push(0); else break;
  return digits.reverse().map((digit) => alphabet[digit]).join("");
}

async function request(path, init = {}, cookie) {
  const headers = new Headers(init.headers || {});
  headers.set("origin", appOrigin);
  if (cookie) headers.set("cookie", cookie);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  const response = await fetch(api + path, { ...init, headers });
  const text = await response.text();
  let body;
  try { body = JSON.parse(text); } catch { body = { text }; }
  return { response, body };
}

function assertOk(result, expected, label) {
  if (result.response.status !== expected) throw new Error(`${label}: expected ${expected}, received ${result.response.status} ${JSON.stringify(result.body).slice(0, 240)}`);
}

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const publicDer = publicKey.export({ format: "der", type: "spki" });
const address = base58Encode(publicDer.subarray(publicDer.length - 32));
const challenge = await request("/v1/auth/challenge", { method: "POST", body: JSON.stringify({ address }) });
assertOk(challenge, 200, "challenge");
const signature = base58Encode(sign(null, Buffer.from(challenge.body.message), privateKey));
const verified = await request("/v1/auth/verify", { method: "POST", body: JSON.stringify({ challengeId: challenge.body.challengeId, address, signature }) });
assertOk(verified, 200, "verify");
const setCookie = verified.response.headers.get("set-cookie") || "";
if (!setCookie.includes("HttpOnly") || !setCookie.includes("SameSite=None") || !setCookie.includes("Secure")) throw new Error("production session cookie is missing cross-site security attributes");
const cookie = setCookie.split(";")[0];
if (!cookie) throw new Error("verify did not issue a session cookie");

const session = await request("/v1/auth/session", {}, cookie);
assertOk(session, 200, "session");
const replay = await request("/v1/auth/verify", { method: "POST", body: JSON.stringify({ challengeId: challenge.body.challengeId, address, signature }) });
assertOk(replay, 401, "challenge replay rejection");
const created = await request("/v1/positions", { method: "POST", body: JSON.stringify({ walletAddress: address, mint, label: "production smoke", thesisText: "Investigate meaningful liquidity deterioration with evidence." }) }, cookie);
assertOk(created, 201, "position create");
const positionId = created.body.positionId;

try {
  const positions = await request("/v1/positions", {}, cookie);
  assertOk(positions, 200, "positions list");
  const detail = await request(`/v1/positions/${positionId}`, {}, cookie);
  assertOk(detail, 200, "position detail");
  const proposal = await request(`/v1/positions/${positionId}/rules/propose`, { method: "POST", body: JSON.stringify({ sourceText: "Watch the verified CoinGecko pool for a material liquidity decline over 24 hours." }) }, cookie);
  assertOk(proposal, 201, "rule propose");
  const approved = await request(`/v1/rules/${proposal.body.ruleId}/approve`, { method: "POST", body: "{}" }, cookie);
  assertOk(approved, 200, "rule approve");
  const rulePaused = await request(`/v1/rules/${proposal.body.ruleId}`, { method: "PATCH", body: JSON.stringify({ action: "pause" }) }, cookie);
  assertOk(rulePaused, 200, "rule pause");
  const ruleResumed = await request(`/v1/rules/${proposal.body.ruleId}`, { method: "PATCH", body: JSON.stringify({ action: "resume" }) }, cookie);
  assertOk(ruleResumed, 200, "rule resume");
  const paused = await request(`/v1/positions/${positionId}`, { method: "PATCH", body: JSON.stringify({ action: "pause" }) }, cookie);
  assertOk(paused, 200, "position pause");
  const resumed = await request(`/v1/positions/${positionId}`, { method: "PATCH", body: JSON.stringify({ action: "resume" }) }, cookie);
  assertOk(resumed, 200, "position resume");
  const exported = await request(`/v1/positions/${positionId}/export`, {}, cookie);
  assertOk(exported, 200, "position export");
  if (!exported.body.rules?.length || !exported.body.timeline?.length) throw new Error("export did not include persisted rule and timeline");
  const ruleDeleted = await request(`/v1/rules/${proposal.body.ruleId}`, { method: "DELETE" }, cookie);
  assertOk(ruleDeleted, 200, "rule delete");
  const incidents = await request("/v1/incidents", {}, cookie);
  assertOk(incidents, 200, "incidents list");
  console.log(JSON.stringify({ authenticated: true, persisted: true, proposed: true, approved: true, rulePaused: true, ruleResumed: true, paused: true, resumed: true, exported: true, ruleDeleted: true, incidentsListed: true }));
} finally {
  const deleted = await request(`/v1/positions/${positionId}`, { method: "DELETE" }, cookie);
  assertOk(deleted, 200, "position delete");
  const loggedOut = await request("/v1/auth/logout", { method: "POST", body: "{}" }, cookie);
  assertOk(loggedOut, 200, "logout");
}
const deletedDetail = await request(`/v1/positions/${positionId}`, {}, cookie);
assertOk(deletedDetail, 401, "deleted position access after logout");
const afterLogout = await request("/v1/auth/session", {}, cookie);
assertOk(afterLogout, 200, "post-logout session");
if (afterLogout.body.authenticated) throw new Error("logout did not revoke the session");
