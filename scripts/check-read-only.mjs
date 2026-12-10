import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const roots = ["apps/worker/src", "packages"];
const forbidden = [
  { label: "Solana transaction broadcast", re: /\b(sendTransaction|sendRawTransaction)\b/ },
  { label: "Jupiter execution", re: /\/(execute|submit)\b/ },
  { label: "private key parsing", re: /\b(Keypair|secretKey|seedPhrase|privateKey)\b/ }
];

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return files(path);
    return /\.(ts|tsx|js|mjs)$/.test(entry.name) ? [path] : [];
  });
}

const violations = [];
for (const root of roots) {
  if (!statSync(root, { throwIfNoEntry: false })) continue;
  for (const file of files(root)) {
    const content = readFileSync(file, "utf8");
    for (const check of forbidden) {
      if (check.re.test(content)) violations.push(file + ": " + check.label);
    }
  }
}
if (violations.length) {
  console.error(violations.join("\n"));
  process.exit(1);
}
console.log("read-only guard passed");
