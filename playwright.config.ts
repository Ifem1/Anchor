import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 60_000,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "line" : "list",
  use: { baseURL: process.env.ANCHOR_E2E_BASE_URL || "https://anchor-solana-agent.vercel.app", trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    // The hosted runner's HTTPS inspection certificate is not in Firefox's trust store.
    // This only relaxes the test browser; production remains HTTPS-verified by clients.
    { name: "firefox", use: { ...devices["Desktop Firefox"], ignoreHTTPSErrors: true } },
  ],
});
