import { expect, test } from "@playwright/test";
import { generateKeyPairSync } from "node:crypto";

function base58(bytes: Uint8Array): string {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const digits = [0];
  for (const byte of bytes) {
    let carry = byte;
    for (let index = 0; index < digits.length; index++) {
      const next = digits[index] * 256 + carry;
      digits[index] = next % 58;
      carry = Math.floor(next / 58);
    }
    while (carry) { digits.push(carry % 58); carry = Math.floor(carry / 58); }
  }
  for (const byte of bytes) if (byte === 0) digits.push(0); else break;
  return digits.reverse().map((digit) => alphabet[digit]).join("");
}

async function installSigningProvider(page: import("@playwright/test").Page): Promise<void> {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const publicDer = new Uint8Array(publicKey.export({ format: "der", type: "spki" }));
  const privateDer = new Uint8Array(privateKey.export({ format: "der", type: "pkcs8" }));
  const address = base58(publicDer.slice(-32));
  await page.addInitScript(({ address, privateBytes }) => {
    const encoded = Uint8Array.from(atob(privateBytes), (char) => char.charCodeAt(0));
    const keyPromise = crypto.subtle.importKey("pkcs8", encoded, { name: "Ed25519" }, false, ["sign"]);
    const provider = {
      connect: async () => ({ publicKey: { toString: () => address } }),
      signMessage: async (message: Uint8Array) => ({ signature: new Uint8Array(await crypto.subtle.sign("Ed25519", await keyPromise, message)) }),
      publicKey: { toString: () => address },
    };
    (window as unknown as { phantom: { solana: unknown }; solana: unknown }).phantom = { solana: provider };
    (window as unknown as { solana: unknown }).solana = provider;
  }, { address, privateBytes: Buffer.from(privateDer).toString("base64") });
}

async function expectAuthenticated(page: import("@playwright/test").Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: /connect wallet/i }).first().click();
  await expect(page.getByText("Private read-only workspace connected.", { exact: false })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: /disconnect/i }).first()).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: /disconnect/i }).first()).toBeVisible({ timeout: 15_000 });
}

test("desktop completes cryptographic wallet authentication and restores the session", async ({ page }) => {
  await installSigningProvider(page);
  await expectAuthenticated(page);
});

test.describe("mobile wallet authentication", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test("keeps the signed session across a mobile reload", async ({ page }) => {
    await installSigningProvider(page);
    await expectAuthenticated(page);
  });
});
