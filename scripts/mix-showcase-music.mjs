import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(process.cwd());
const dir = path.join(ROOT, "evidence", "demo", "anchor-showcase-20261211");
const source = path.join(dir, "anchor-showcase-voiceover.mp4");
const music = "/tmp/anchor-background-music-20261212.m4a";
const output = path.join(dir, "anchor-showcase-voiceover-music.mp4");
const duration = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", source], { encoding: "utf8" }).trim());

const chord = (a, b, c) => `(sin(2*PI*${a}*t)+sin(2*PI*${b}*t)+sin(2*PI*${c}*t))/3`;
const position = "mod(t,16)";
const progression = `if(lt(${position},4),${chord(220,277.18,329.63)},if(lt(${position},8),${chord(174.61,220,261.63)},if(lt(${position},12),${chord(130.81,164.81,196)},${chord(196,246.94,293.66)})))`;
const pad = `0.1*${progression}*(0.78+0.22*sin(2*PI*0.075*t))`;
const pulse = "0.045*sin(2*PI*70*t)*exp(-mod(t,2)*3.8)+0.018*sin(2*PI*880*t)*if(lt(mod(t,1),0.05),1-mod(t,1)/0.05,0)";
const musicFilter = `aevalsrc=exprs='(${pad})+(${pulse})':d=${duration}:s=44100,volume=0.42,afade=t=in:st=0:d=2,afade=t=out:st=${Math.max(0, duration - 2)}:d=2,pan=stereo|c0=c0|c1=c0`;

execFileSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", musicFilter, "-t", String(duration), "-c:a", "aac", "-b:a", "96k", music], { stdio: "inherit" });

const mixFilter = [
  "[1:a]volume=0.75[musicbed]",
  "[musicbed][0:a]sidechaincompress=threshold=0.025:ratio=8:attack=20:release=280:makeup=1[ducked]",
  "[0:a][ducked]amix=inputs=2:duration=longest:normalize=0,alimiter=limit=0.92[a]",
].join(";");

execFileSync("ffmpeg", [
  "-y", "-v", "error", "-i", source, "-i", music,
  "-filter_complex", mixFilter,
  "-map", "0:v:0", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", output,
], { stdio: "inherit" });

const manifest = {
  type: "edited-showcase-cut-with-voiceover-and-original-music",
  sourceVideo: "evidence/demo/anchor-showcase-20261211/anchor-showcase-voiceover.mp4",
  output: "evidence/demo/anchor-showcase-20261211/anchor-showcase-voiceover-music.mp4",
  durationSeconds: duration,
  outputResolution: "1920x1080",
  voice: "ElevenLabs voiceover",
  music: "Original procedural ambient/electronic bed generated locally; no external or copyrighted source track.",
  mixing: "Music is sidechain-ducked below the narration and limited to avoid clipping.",
  truthBoundary: "All product frames come from the verified production capture. The controlled replay scenes remain labeled and are not live observations.",
};
fs.writeFileSync(path.join(dir, "music-manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(JSON.stringify({ output: manifest.output, durationSeconds: duration, music: manifest.music }, null, 2));
