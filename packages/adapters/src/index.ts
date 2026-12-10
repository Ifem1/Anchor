export const SOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export type CoinGeckoToken = {
  id: string;
  type: string;
  attributes: Record<string, unknown>;
  relationships?: Record<string, unknown>;
};

export type CoinGeckoPool = {
  id: string;
  type: string;
  attributes: Record<string, unknown>;
  relationships?: Record<string, unknown>;
};

export type HeliusJsonRpc<T> = {
  jsonrpc: "2.0";
  id: number | string;
  result?: T;
  error?: { code: number; message: string; data?: unknown };
};

export type NormalizedWalletToken = {
  mint: string;
  rawAmount: string;
  decimals: number;
  uiAmount: number | null;
  tokenAccount: string;
  owner: string;
  tokenProgram: string;
  tokenAccounts?: string[];
};

export function asStringNumber(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : typeof value === "number" && Number.isFinite(value) ? String(value) : null;
}

export function extractUsd(attributes: Record<string, unknown>): number | null {
  const candidates = [attributes.price_usd, attributes.reserve_in_usd, attributes.volume_usd, attributes.market_cap_usd];
  for (const candidate of candidates) {
    const value = Number(candidate);
    if (Number.isFinite(value)) return value;
  }
  return null;
}
