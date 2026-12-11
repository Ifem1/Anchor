import { chromium } from "@playwright/test";
import { generateKeyPairSync } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const APP_URL = process.env.ANCHOR_APP_URL || "https://anchor-solana-agent.vercel.app";
const API_URL = process.env.ANCHOR_API_URL || "https://anchor-api.anchor-lifecycle.workers.dev";
// Public mainnet pool address observed through CoinGecko; Helius reports a real wrapped-SOL balance.
// Address entry remains read-only and does not prove ownership or cost basis.
const PUBLIC_WALLET = "HWwd82pM8UbLybbBMfCnBKJNikThREAF8nHTh9Jp9g8c";
const ROOT = path.resolve(process.cwd());
const timestamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
const outputDir = path.join(ROOT, "evidence", "demo", `raw-production-${timestamp}`);
const webmDir = path.join(outputDir, "webm");
fs.mkdirSync(webmDir, { recursive: true });

const scenes = [];

function base58(bytes) {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const digits = [0];
  for (const byte of bytes) {
    let carry = byte;
    for (let i = 0; i < digits.length; i++) {
      const next = digits[i] * 256 + carry;
      digits[i] = next % 58;
      carry = Math.floor(next / 58);
    }
    while (carry) { digits.push(carry % 58); carry = Math.floor(carry / 58); }
  }
  for (const byte of bytes) if (byte === 0) digits.push(0); else break;
  return digits.reverse().map((digit) => alphabet[digit]).join("");
}

function makeWallet() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const publicDer = new Uint8Array(publicKey.export({ format: "der", type: "spki" }));
  const privateDer = new Uint8Array(privateKey.export({ format: "der", type: "pkcs8" }));
  return { address: base58(publicDer.slice(-32)), privateBytes: Buffer.from(privateDer).toString("base64") };
}

async function installSigningProvider(page, wallet) {
  await page.addInitScript(({ address, privateBytes }) => {
    const encoded = Uint8Array.from(atob(privateBytes), (char) => char.charCodeAt(0));
    const keyPromise = crypto.subtle.importKey("pkcs8", encoded, { name: "Ed25519" }, false, ["sign"]);
    const provider = {
      connect: async () => ({ publicKey: { toString: () => address } }),
      signMessage: async (message) => ({ signature: new Uint8Array(await crypto.subtle.sign("Ed25519", await keyPromise, message)) }),
      publicKey: { toString: () => address },
    };
    window.phantom = { solana: provider };
    window.solana = provider;
  }, wallet);
}

async function openProduction(page) {
  await page.goto(APP_URL, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.waitForTimeout(2_000);
}

async function waitForText(page, text, timeout = 60_000) {
  await page.getByText(text, { exact: false }).first().waitFor({ state: "visible", timeout });
}

async function scrollTo(page, selector) {
  await page.locator(selector).scrollIntoViewIfNeeded();
  await page.waitForTimeout(1_500);
}

async function explorePublicWallet(page) {
  await page.locator(".explorer-input").fill(PUBLIC_WALLET);
  await page.getByRole("button", { name: /explore address/i }).click();
  await waitForText(page, "Exposure in focus");
  await page.waitForTimeout(3_000);
  await scrollTo(page, ".live-positions");
}

async function connectWallet(page, wallet) {
  await page.getByRole("button", { name: /connect wallet/i }).first().click();
  await page.getByRole("button", { name: /disconnect/i }).first().waitFor({ state: "visible", timeout: 60_000 });
  await page.waitForTimeout(1_500);
}

async function chooseLiveMint(page, preferredIndex = 0) {
  const select = page.locator(".save-section select");
  await select.waitFor({ state: "visible", timeout: 60_000 });
  const options = await select.locator("option").evaluateAll((items) => items.map((item) => ({ value: item.value, label: item.textContent || "" })).filter((item) => item.value));
  if (!options.length) throw new Error("No live token was available for the production position clip");
  const option = options[preferredIndex] || options[0];
  await select.selectOption(option.value);
  return option;
}

async function createAndApprovePosition(page, state, wallet) {
  await connectWallet(page, wallet);
  await explorePublicWallet(page);
  const marketIndex = await openMarketEvidence(page);
  await page.locator(".market-section").getByRole("button", { name: /close/i }).click();
  await page.waitForTimeout(500);
  await scrollTo(page, ".save-section");
  await chooseLiveMint(page, marketIndex);
  await page.getByLabel("Label").fill("production demonstration watch");
  await page.getByLabel("Your thesis").fill("Investigate meaningful CoinGecko pool deterioration while keeping the Solana exposure and exit evidence visible.");
  const createResponse = page.waitForResponse((response) => response.url().endsWith("/v1/positions") && response.request().method() === "POST");
  await page.getByRole("button", { name: /save private position/i }).click();
  const created = await createResponse;
  state.positionId = (await created.json()).positionId;
  await waitForText(page, "Position saved privately.");
  await waitForText(page, "PRIVATE DECISION TIMELINE");
  await scrollTo(page, ".detail-section");
  await page.locator(".rule-builder textarea").fill("Alert me if the verified CoinGecko pool loses meaningful liquidity over the historical comparison window.");
  await page.getByRole("button", { name: "Propose rule" }).click();
  await waitForText(page, "DRAFT · APPROVAL REQUIRED");
  await page.waitForTimeout(2_500);
  await page.getByRole("button", { name: /approve monitoring/i }).click();
  await waitForText(page, "rule approved");
  await page.waitForTimeout(2_500);
  state.wallet = wallet;
}

async function cleanupPosition(browser, state) {
  if (!state.positionId || !state.wallet) return;
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  try {
    await installSigningProvider(page, state.wallet);
    await openProduction(page);
    await connectWallet(page, state.wallet);
    const result = await page.evaluate(async ({ api, positionId }) => {
      const response = await fetch(`${api}/v1/positions/${positionId}`, { method: "DELETE", credentials: "include" });
      return { status: response.status, body: await response.text() };
    }, { api: API_URL, positionId: state.positionId });
    if (result.status !== 200) throw new Error(`cleanup failed with HTTP ${result.status}`);
  } finally {
    await context.close();
  }
}

async function openMarketEvidence(page) {
  const cards = page.locator(".exposure-card");
  for (let i = 0; i < await cards.count(); i++) {
    await cards.nth(i).getByRole("button", { name: /open market evidence/i }).click();
    await page.waitForTimeout(2_500);
    if (await page.locator(".market-section").isVisible().catch(() => false)) {
      await scrollTo(page, ".market-section");
      return i;
    }
  }
  throw new Error("No live CoinGecko market panel was available in the production wallet view");
}

async function openQuote(page) {
  const cards = page.locator(".exposure-card");
  for (let i = 0; i < await cards.count(); i++) {
    const card = cards.nth(i);
    const button = card.getByRole("button", { name: /check quote/i }).first();
    if (!await button.isVisible().catch(() => false)) continue;
    await button.click();
    await page.waitForTimeout(5_000);
    if (await card.locator(".quote-result").first().isVisible().catch(() => false)) {
      await card.scrollIntoViewIfNeeded();
      await page.waitForTimeout(2_000);
      return;
    }
  }
  throw new Error("No live Jupiter quote result was available in the production wallet view");
}

async function recordScene(browser, scene) {
  const context = await browser.newContext({
    viewport: scene.viewport || { width: 1920, height: 1080 },
    recordVideo: { dir: webmDir, size: scene.videoSize || scene.viewport || { width: 1920, height: 1080 } },
    colorScheme: "light",
  });
  const page = await context.newPage();
  const video = page.video();
  let error;
  try {
    await scene.run(page, scene.state);
    await page.waitForTimeout(2_000);
  } catch (cause) {
    error = cause;
  }
  await context.close();
  const webmPath = await video.path();
  const mp4Path = path.join(outputDir, `${scene.id}.mp4`);
  const mobile = Boolean(scene.viewport && scene.viewport.width < 1000);
  const filter = mobile
    ? "scale=960:844:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=0x111111,format=yuv420p"
    : "scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=0x111111,format=yuv420p";
  execFileSync("ffmpeg", ["-y", "-i", webmPath, "-vf", filter, "-r", "30", "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-movflags", "+faststart", "-an", mp4Path], { stdio: "ignore" });
  const stat = fs.statSync(mp4Path);
  const entry = { id: scene.id, title: scene.title, mode: scene.mode, source: APP_URL, viewport: scene.viewport || { width: 1920, height: 1080 }, output: path.relative(ROOT, mp4Path), bytes: stat.size, notes: scene.notes };
  scenes.push(entry);
  if (error) throw error;
}

const browser = await chromium.launch({ headless: true });
try {
  await recordScene(browser, {
    id: "01-landing-introduction",
    title: "Landing experience and product introduction",
    mode: "live-production-ui",
    notes: "Hero, provider rail and the read-only Decision Intelligence framing.",
    run: async (page) => {
      await openProduction(page);
      await page.waitForTimeout(2_500);
      await scrollTo(page, ".provider-rail");
    },
  });

  const authWallet = makeWallet();
  await recordScene(browser, {
    id: "02-wallet-authentication",
    title: "Wallet authentication",
    mode: "live-production-ui",
    notes: "Temporary in-memory Ed25519 signer; no wallet funding and no transaction signature.",
    run: async (page) => {
      await installSigningProvider(page, authWallet);
      await openProduction(page);
      await connectWallet(page, authWallet);
      await page.waitForTimeout(2_500);
    },
  });

  await recordScene(browser, {
    id: "03-solana-wallet-exploration",
    title: "Real Solana wallet exploration",
    mode: "live-mainnet-observation",
    notes: "Public Solana/Helius wallet snapshot with SPL and Token-2022 aggregation.",
    run: async (page) => {
      await openProduction(page);
      await explorePublicWallet(page);
    },
  });

  await recordScene(browser, {
    id: "04-coingecko-market-intelligence",
    title: "CoinGecko market intelligence",
    mode: "live-mainnet-observation",
    notes: "Live CoinGecko token and pool evidence, exact pool identity and coverage disclosure.",
    run: async (page) => {
      await openProduction(page);
      await explorePublicWallet(page);
      await openMarketEvidence(page);
    },
  });

  const thesisState = {};
  try {
    await recordScene(browser, {
      id: "05-thesis-rule-approval",
      title: "Thesis creation, rule generation and approval",
      mode: "live-production-ui",
      state: thesisState,
      notes: "Signed private position, human thesis note, CoinGecko-backed OpenAI rule draft and explicit approval.",
      run: async (page, state) => {
        await installSigningProvider(page, authWallet);
        await openProduction(page);
        await createAndApprovePosition(page, state, authWallet);
      },
    });
  } finally {
    await cleanupPosition(browser, thesisState);
  }

  await recordScene(browser, {
    id: "06-monitoring-notifications-replay",
    title: "Autonomous monitoring results and notifications",
    mode: "controlled-replay-in-production-ui",
    notes: "The modal is explicitly labeled CONTROLLED REPLAY; it demonstrates six verified cases without presenting replay data as live monitoring.",
    run: async (page) => {
      await openProduction(page);
      await page.getByRole("button", { name: /open sample investigation/i }).first().click();
      await waitForText(page, "CONTROLLED REPLAY · REPRODUCIBLE EVIDENCE");
      await page.waitForTimeout(4_000);
    },
  });

  await recordScene(browser, {
    id: "07-investigation-evidence-replay",
    title: "Validated investigations and supporting evidence",
    mode: "controlled-replay-in-production-ui",
    notes: "Production UI replay showing BREACHED, MET, UNKNOWN, MIGRATION, EXIT and CONFLICT evidence cases; the replay disclosure remains visible.",
    run: async (page) => {
      await openProduction(page);
      await page.getByRole("button", { name: /open sample investigation/i }).first().click();
      await waitForText(page, "CONTROLLED REPLAY · REPRODUCIBLE EVIDENCE");
      await page.getByRole("button", { name: /review the evidence model/i }).click();
      await page.waitForTimeout(3_000);
      await scrollTo(page, "#investigations");
    },
  });

  await recordScene(browser, {
    id: "08-jupiter-position-sized-quote",
    title: "Jupiter position-sized quote estimate",
    mode: "live-mainnet-observation",
    notes: "Live amount-specific Jupiter quote attempt bound to the public wallet, exact mint and raw amount; no route remains an explicit unknown.",
    run: async (page) => {
      await openProduction(page);
      await explorePublicWallet(page);
      await openQuote(page);
    },
  });

  const timelineState = {};
  const timelineWallet = makeWallet();
  try {
    await recordScene(browser, {
      id: "09-decision-timeline",
      title: "Decision timeline",
      mode: "live-production-ui",
      state: timelineState,
      notes: "Live private timeline showing the saved reason and approved monitoring state; no evaluation is fabricated before the scheduler runs.",
      run: async (page, state) => {
        await installSigningProvider(page, timelineWallet);
        await openProduction(page);
        await createAndApprovePosition(page, state, timelineWallet);
        await scrollTo(page, ".detail-section");
      },
    });
  } finally {
    await cleanupPosition(browser, timelineState);
  }

  await recordScene(browser, {
    id: "10-mobile-experience",
    title: "Mobile experience",
    mode: "live-mainnet-observation",
    viewport: { width: 390, height: 844 },
    videoSize: { width: 390, height: 844 },
    notes: "Real mobile viewport; delivery MP4 is padded to 1920×1080 without overlays.",
    run: async (page) => {
      await openProduction(page);
      await page.locator(".explorer-input").fill(PUBLIC_WALLET);
      await page.getByRole("button", { name: /explore address/i }).click();
      await waitForText(page, "Exposure in focus");
      await page.waitForTimeout(2_500);
    },
  });
} finally {
  await browser.close();
}

const listFile = path.join(outputDir, "concat.txt");
fs.writeFileSync(listFile, scenes.map((scene) => `file '${path.resolve(ROOT, scene.output).replaceAll("'", "'\\''")}'`).join("\n") + "\n");
const combinedPath = path.join(outputDir, "anchor-production-raw-combined.mp4");
execFileSync("ffmpeg", ["-y", "-f", "concat", "-safe", "0", "-i", listFile, "-c", "copy", "-movflags", "+faststart", combinedPath], { stdio: "ignore" });

const manifest = {
  recordedAt: new Date().toISOString(),
  application: APP_URL,
  api: API_URL,
  outputResolution: "1920x1080",
  audio: "none; no narration or music recorded",
  readOnlyBoundary: "No transactions, funding, custody or wallet signing beyond authentication message signatures.",
  liveEvidence: "Live production UI and public mainnet provider responses are marked live-mainnet-observation.",
  replayEvidence: "The monitoring/investigation clips are explicitly marked controlled-replay-in-production-ui by the product itself.",
  temporaryAuthWallet: "Generated in memory for Ed25519 message authentication and not persisted in the manifest or repository.",
  clips: scenes,
  combined: path.relative(ROOT, combinedPath),
};
fs.writeFileSync(path.join(outputDir, "scene-manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(JSON.stringify({ outputDir: path.relative(ROOT, outputDir), clips: scenes.length, combined: path.relative(ROOT, combinedPath), manifest: path.relative(ROOT, path.join(outputDir, "scene-manifest.json")) }, null, 2));
