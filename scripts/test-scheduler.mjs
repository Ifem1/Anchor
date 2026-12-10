import { execFileSync } from "node:child_process";

const sql = [
  "DELETE FROM scheduler_leases WHERE name = 'ci-concurrency'",
  "INSERT INTO scheduler_leases (name, holder, expires_at, acquired_at) VALUES ('ci-concurrency', 'holder-a', '2099-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')",
  "UPDATE scheduler_leases SET holder = 'holder-b' WHERE name = 'ci-concurrency' AND expires_at < '2026-01-01T00:00:01.000Z'",
  "SELECT changes() AS second_claim",
  "UPDATE scheduler_leases SET holder = 'holder-c' WHERE name = 'ci-concurrency' AND expires_at < '2100-01-01T00:00:00.000Z'",
  "SELECT changes() AS expired_claim",
  "SELECT holder FROM scheduler_leases WHERE name = 'ci-concurrency'",
].join(";");

const output = execFileSync("npx", ["wrangler", "d1", "execute", "anchor-db", "--local", "--yes", "--json", "--command", sql, "--config", "apps/worker/wrangler.jsonc"], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
if (!/"second_claim"\s*:\s*0/.test(output) || !/"expired_claim"\s*:\s*1/.test(output) || !/"holder"\s*:\s*"holder-c"/.test(output)) {
  throw new Error("Scheduler lease concurrency contract failed:\n" + output);
}
console.log("Scheduler lease concurrency contract passed");
