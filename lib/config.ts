/**
 * Server-only settings. Import this from API routes and server libs, never
 * from a component. Next.js would otherwise risk bundling the key for the browser.
 */

export type CoinGeckoPlan = "pro" | "demo";

export type CoinGeckoConfig = {
  plan: CoinGeckoPlan;
  apiKey: string;
  hasKey: boolean;
  /** Host for on-chain DEX endpoints (pools, tokens, holders). */
  onchainBase: string;
  /** Host for market endpoints such as simple/token_price. */
  marketBase: string;
  /** Header name CoinGecko expects. Unused when hasKey is false. */
  keyHeader: "x-cg-pro-api-key" | "x-cg-demo-api-key";
};

const PUBLIC_RPC = "https://api.mainnet-beta.solana.com";

export function coinGeckoConfig(): CoinGeckoConfig {
  const plan: CoinGeckoPlan = process.env.COINGECKO_PLAN?.trim().toLowerCase() === "pro" ? "pro" : "demo";
  const apiKey = process.env.COINGECKO_API_KEY?.trim() ?? "";
  // A "pro" plan with no key still uses the public hosts. Otherwise a half-filled
  // .env.local would send market calls to pro-api and get a 401.
  const authedPro = plan === "pro" && apiKey.length > 0;
  return {
    plan,
    apiKey,
    hasKey: apiKey.length > 0,
    onchainBase: authedPro ? "https://pro-api.coingecko.com/api/v3/onchain" : "https://api.coingecko.com/api/v3/onchain",
    marketBase: authedPro ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3",
    keyHeader: authedPro ? "x-cg-pro-api-key" : "x-cg-demo-api-key",
  };
}

export function solanaRpcUrl(): string {
  const configured = process.env.SOLANA_RPC_URL?.trim();
  return configured || PUBLIC_RPC;
}

/** Hostname only. RPC URLs often hide an API key in the path or query string. */
export function solanaRpcHost(): string {
  try {
    return new URL(solanaRpcUrl()).host;
  } catch {
    return "invalid RPC URL";
  }
}

export function isOfficialPublicRpc(url = solanaRpcUrl()): boolean {
  try {
    const host = new URL(url).host;
    return host === "api.mainnet-beta.solana.com" || host === "api.mainnet.solana.com";
  } catch {
    return false;
  }
}
