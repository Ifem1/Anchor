import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(process.cwd());
const dir = path.join(ROOT, "evidence", "demo", "anchor-showcase-20261211");
const silent = path.join(dir, "anchor-showcase-cut.mp4");
const voiceover = path.join(dir, "voiceover.mp3");
const output = path.join(dir, "anchor-showcase-voiceover.mp4");

function duration(file) {
  return Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", file], { encoding: "utf8" }).trim());
}

const videoDuration = duration(silent);
const audioDuration = duration(voiceover);
const tail = Math.max(0, audioDuration - videoDuration + 0.15);
const finalDuration = Math.max(videoDuration, audioDuration);

execFileSync("ffmpeg", [
  "-y", "-i", silent, "-i", voiceover,
  "-filter_complex", `[0:v]tpad=stop_mode=clone:stop_duration=${tail}[v]`,
  "-map", "[v]", "-map", "1:a:0",
  "-t", String(finalDuration),
  "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
  "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", output,
], { stdio: "ignore" });

const manifest = {
  type: "edited-showcase-cut-with-voiceover",
  sourceVideo: "evidence/demo/anchor-showcase-20261211/anchor-showcase-cut.mp4",
  voiceoverAudio: "evidence/demo/anchor-showcase-20261211/voiceover.mp3",
  output: "evidence/demo/anchor-showcase-20261211/anchor-showcase-voiceover.mp4",
  voiceProvider: "ElevenLabs",
  voiceId: process.env.ELEVENLABS_VOICE_ID || "JBFqnCBsd6RMkjVDRZzb",
  narrationScript: "evidence/demo/anchor-showcase-20261211/voiceover-script.txt",
  durationSeconds: finalDuration,
  outputResolution: "1920x1080",
  audio: "ElevenLabs voiceover; no music",
  tailHandling: `Final end card held for ${tail.toFixed(2)} seconds so the complete narration finishes without cutting the evidence story.`,
  truthBoundary: "All product frames come from the verified production capture. The controlled replay scenes remain labeled and are not live observations.",
};
fs.writeFileSync(path.join(dir, "voiceover-manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(JSON.stringify({ output: manifest.output, durationSeconds: finalDuration, tailSeconds: tail }, null, 2));
