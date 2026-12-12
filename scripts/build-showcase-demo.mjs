import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(process.cwd());
const RAW = path.join(ROOT, "evidence", "demo", "raw-production-20261211T115605Z");
const OUTPUT = path.join(ROOT, "evidence", "demo", "anchor-showcase-20261211");
const TEMP = "/tmp/anchor-showcase-build-20261211";
const FONT = "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf";

fs.mkdirSync(OUTPUT, { recursive: true });
fs.mkdirSync(TEMP, { recursive: true });

const clips = {
  landing: path.join(RAW, "01-landing-introduction.mp4"),
  wallet: path.join(RAW, "03-solana-wallet-exploration.mp4"),
  market: path.join(RAW, "04-coingecko-market-intelligence.mp4"),
  thesis: path.join(RAW, "05-thesis-rule-approval.mp4"),
  replay: path.join(RAW, "06-monitoring-notifications-replay.mp4"),
  evidence: path.join(RAW, "07-investigation-evidence-replay.mp4"),
  quote: path.join(RAW, "08-jupiter-position-sized-quote.mp4"),
  timeline: path.join(RAW, "09-decision-timeline.mp4"),
  mobile: path.join(RAW, "10-mobile-experience.mp4"),
};

const scenes = [
  { id: "01-intro", kind: "title", duration: 5, kicker: "ANCHOR / DECISIONS UNDER WATCH", line1: "A market alert says what moved.", line2: "Anchor shows what it means.", sub: "CoinGecko intelligence + Solana exposure + evidence-bound investigation", tag: "READ-ONLY / LIVE PRODUCTION" },
  { id: "02-reason", kind: "clip", input: clips.landing, start: 2, duration: 4.4, label: "01 / START WITH THE REASON", caption: "A thesis begins with a question, not a price alert." },
  { id: "03-exposure", kind: "clip", input: clips.wallet, start: 4, duration: 5.2, label: "02 / LIVE MAINNET OBSERVATION", caption: "Solana / Helius verifies the exposure." },
  { id: "04-market", kind: "clip", input: clips.market, start: 10.5, duration: 6, label: "03 / COINGECKO MARKET INTELLIGENCE", caption: "Exact pool identity. Coverage stays visible." },
  { id: "05-bridge", kind: "title", duration: 3, kicker: "THE SIGNAL IS NOT THE DECISION", line1: "Evidence comes first.", line2: "Explanation comes second.", sub: "Anchor keeps the baseline, measurement, coverage and provenance attached." },
  { id: "06-thesis-rule", kind: "clip", input: clips.thesis, start: 18.5, duration: 12.8, label: "04 / SAVE THE REASON", caption: "Human thesis becomes an approved CoinGecko rule." },
  { id: "07-replay", kind: "clip", input: clips.replay, start: 1.5, duration: 7, label: "05 / CONTROLLED REPLAY", caption: "BREACHED → investigation → supporting evidence." },
  { id: "08-evidence", kind: "clip", input: clips.evidence, start: 1.5, duration: 7, label: "06 / EVIDENCE BEFORE EXPLANATION", caption: "Validated claims stay tied to observations." },
  { id: "09-quote", kind: "clip", input: clips.quote, start: 5, duration: 8, label: "07 / JUPITER QUOTE-ONLY", caption: "Position-sized estimate. Never a transaction." },
  { id: "10-timeline", kind: "clip", input: clips.timeline, start: 15, duration: 9, label: "08 / DECISION TIMELINE", caption: "Scheduler execution and financial evaluation stay distinct." },
  { id: "11-mobile", kind: "clip", input: clips.mobile, start: 1, duration: 5.5, label: "09 / BUILT FOR THE JUDGE", caption: "Desktop, mobile, and no funded wallet required." },
  { id: "12-outro", kind: "title", duration: 5, kicker: "ANCHOR", line1: "CoinGecko defines the signal.", line2: "Solana establishes exposure.", sub: "Anchor keeps the decision honest.\nLive production walkthrough · controlled replay labeled · read-only by design", tag: "COINGECKO × SOLANA / AI AGENT TRACK" },
];

function escapeText(value) {
  return value.replaceAll("\\", "\\\\").replaceAll(":", "\\:").replaceAll(",", "\\,").replaceAll("'", "\\'");
}

function draw(text, x, y, size, color) {
  return `drawtext=fontfile=${FONT}:text='${escapeText(text)}':fontcolor=${color}:fontsize=${size}:x=${x}:y=${y}`;
}

function run(args) {
  execFileSync("ffmpeg", args, { stdio: "ignore" });
}

function titleFilter(scene) {
  const last = scene.duration - 0.3;
  const filters = [
    "format=yuv420p",
    "drawbox=x=120:y=118:w=18:h=660:color=0xf1ae36:t=fill",
    draw(scene.kicker, 190, 150, 27, "0xb5d6c3"),
    draw(scene.line1, 190, 300, 68, "0xf6f3e9"),
    draw(scene.line2, 190, 390, 68, "0xf1ae36"),
    draw(scene.sub.split("\n")[0], 190, 540, 29, "0xd6e6dc"),
  ];
  if (scene.sub.includes("\n")) filters.push(draw(scene.sub.split("\n")[1], 190, 585, 29, "0xd6e6dc"));
  if (scene.tag) {
    filters.push("drawbox=x=190:y=715:w=610:h=64:color=0xf1ae36:t=fill");
    filters.push(draw(scene.tag, 220, 734, 23, "0x0e3227"));
  }
  filters.push(`fade=t=in:st=0:d=0.35`);
  if (scene.id !== "12-outro") filters.push(`fade=t=out:st=${last}:d=0.3`);
  return filters.join(",");
}

function clipFilter(scene) {
  const last = scene.duration - 0.3;
  return [
    "scale=1920:1080:force_original_aspect_ratio=decrease",
    "pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=0xf7f4eb",
    "format=yuv420p",
    "drawbox=x=70:y=58:w=810:h=76:color=0x0e3227@0.95:t=fill",
    draw(scene.label, 98, 82, 25, "0xf3f4e9"),
    "drawbox=x=70:y=944:w=1780:h=76:color=0x0e3227@0.92:t=fill",
    draw(scene.caption, 102, 968, 24, "0xf3f4e9"),
    `fade=t=in:st=0:d=0.25`,
    `fade=t=out:st=${last}:d=0.3`,
  ].join(",");
}

const segmentPaths = [];
for (const scene of scenes) {
  const output = path.join(TEMP, `${scene.id}.mp4`);
  if (scene.kind === "title") {
    run(["-y", "-f", "lavfi", "-i", "color=c=0x0e3227:s=1920x1080:r=30", "-t", String(scene.duration), "-vf", titleFilter(scene), "-r", "30", "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-an", output]);
  } else {
    run(["-y", "-ss", String(scene.start), "-i", scene.input, "-t", String(scene.duration), "-vf", clipFilter(scene), "-r", "30", "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-an", output]);
  }
  segmentPaths.push(output);
}

const concat = path.join(TEMP, "concat.txt");
fs.writeFileSync(concat, segmentPaths.map((item) => `file '${item.replaceAll("'", "'\\''")}'`).join("\n") + "\n");
const output = path.join(OUTPUT, "anchor-showcase-cut.mp4");
run(["-y", "-f", "concat", "-safe", "0", "-i", concat, "-c", "copy", "-movflags", "+faststart", output]);

const manifest = {
  recordedAt: "2026-12-11",
  type: "edited-showcase-cut",
  source: "Production MP4 clips in evidence/demo/raw-production-20261211T115605Z",
  output: "evidence/demo/anchor-showcase-20261211/anchor-showcase-cut.mp4",
  outputResolution: "1920x1080",
  audio: "none; silent visual edit",
  truthBoundary: "All product frames come from the verified production capture. The controlled replay scenes remain labeled and are not live observations.",
  scenes: scenes.map(({ id, kind, start, duration, label, caption, kicker, line1, line2 }) => ({ id, kind, start: start ?? 0, duration, label: label ?? kicker, caption: caption ?? [line1, line2].filter(Boolean).join(" ") })),
};
fs.writeFileSync(path.join(OUTPUT, "showcase-manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(JSON.stringify({ output: manifest.output, durationSeconds: scenes.reduce((sum, scene) => sum + scene.duration, 0), scenes: scenes.length }, null, 2));
