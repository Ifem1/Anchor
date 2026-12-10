import { execFileSync } from "node:child_process";

const args = ["wrangler", "d1", "execute", "anchor-db", "--local", "--config", "apps/worker/wrangler.jsonc", "--command", "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('scheduler_runs','rate_limit_buckets','claim_evidence','timeline_events') ORDER BY name;"];
const output = execFileSync("npx", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
for (const table of ["claim_evidence", "rate_limit_buckets", "scheduler_runs", "timeline_events"]) {
  if (!output.includes(table)) throw new Error("D1 schema missing " + table);
}
console.log("D1 schema contract passed");
