import fs from "node:fs/promises";
import path from "node:path";
import { fetch as undiciFetch, ProxyAgent } from "undici";

const ROOT = path.resolve(process.cwd());
const apiKey = process.env.ELEVENLABS_API_KEY;
const voiceId = process.env.ELEVENLABS_VOICE_ID || "JBFqnCBsd6RMkjVDRZzb";
const inputPath = path.join(ROOT, "evidence", "demo", "anchor-showcase-20261211", "voiceover-script.txt");
const outputPath = path.join(ROOT, "evidence", "demo", "anchor-showcase-20261211", "voiceover.mp3");
const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;

if (!apiKey) throw new Error("ELEVENLABS_API_KEY is required and must not be committed");
const text = await fs.readFile(inputPath, "utf8");
const response = await undiciFetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
  method: "POST",
  headers: {
    "xi-api-key": apiKey,
    "content-type": "application/json",
    accept: "audio/mpeg",
  },
  body: JSON.stringify({
    text,
    model_id: "eleven_multilingual_v2",
    output_format: "mp3_44100_128",
    voice_settings: { stability: 0.52, similarity_boost: 0.78, style: 0.18, use_speaker_boost: true },
  }),
  dispatcher: proxy ? new ProxyAgent(proxy) : undefined,
});

if (!response.ok) throw new Error(`ElevenLabs returned HTTP ${response.status}`);
await fs.writeFile(outputPath, Buffer.from(await response.arrayBuffer()));
console.log(JSON.stringify({ output: path.relative(ROOT, outputPath), voiceId, bytes: (await fs.stat(outputPath)).size }, null, 2));
