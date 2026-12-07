/**
 * CoinGecko access, server-side only.
 *
 * With COINGECKO_PLAN=pro and a key, on-chain calls go to pro-api.coingecko.com
 * (header x-cg-pro-api-key). That is the host an Analyst key uses, and it is
 * what unlocks /top_holders.
 *
 * With COINGECKO_PLAN=demo and a key, calls go to api.coingecko.com
 * (header x-cg-demo-api-key).
 *
 * If the key is missing, or CoinGecko answers 401/403/429/5xx, pool and token
 * calls fall back to the public GeckoTerminal API, which speaks the same
 * JSON shape. Top holders are not on that public API. We do not call them
 * there.
 *
 * Market cross-check uses /simple/token_price/solana, which answers without a
 * key (tight rate limit). A key raises that limit. Results are cached ~60s.
 */

import { coinGeckoConfig } from "./config";
import { RateLimitError } from "./errors";
import { getJson, rateLimitMessage } from "./http";
import { num } from "./json";

export type OnchainHit = {
  status: number;
  json: unknown;
  source: "coingecko" | "geckoterminal";
  fellBack: boolean;
  cached: boolean;
};

export type MarketQuote = {
  priceUsd: number | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
};

const GT = "https://api.geckoterminal.com/api/v2";

export async function getOnchain(pathAndQuery: string, fresh = false): Promise<OnchainHit> {
  const config = coinGeckoConfig();
  if (!config.hasKey) {
    const hit = await getJson(`${GT}${pathAndQuery}`, {}, fresh);
    return { ...hit, source: "geckoterminal", fellBack: false };
  }

  const headers = { [config.keyHeader]: config.apiKey, accept: "application/json" };
  const primary = await getJson(`${config.onchainBase}${pathAndQuery}`, headers, fresh);
  if (primary.status === 200) {
    return { ...primary, source: "coingecko", fellBack: false };
  }

  // 404 on a real mint should be confirmed. 401/403 means this key cannot call
  // the route. 429 and 5xx mean we would rather show public pool data than fail.
  const fallback = await getJson(`${GT}${pathAndQuery}`, {}, fresh);
  if (primary.status === 429 && fallback.status === 429) {
    throw new RateLimitError(rateLimitMessage("CoinGecko"));
  }
  if (fallback.status === 200) {
    return { ...fallback, source: "geckoterminal", fellBack: true };
  }
  if (!fallback.status && primary.status === 429) {
    throw new RateLimitError(rateLimitMessage("CoinGecko"));
  }
  return {
    status: fallback.status || primary.status,
    json: fallback.json ?? primary.json,
    source: fallback.status ? "geckoterminal" : "coingecko",
    fellBack: true,
    cached: fallback.cached,
  };
}

/** Analyst-and-above. Returns the raw hit; caller treats non-200 as "no holders". */
export async function getTopHolders(mint: string, fresh = false): Promise<OnchainHit | null> {
  const config = coinGeckoConfig();
  if (!config.hasKey || config.plan !== "pro") return null;
  const path = `/networks/solana/tokens/${encodeURIComponent(mint)}/top_holders?holders=40`;
  const headers = { [config.keyHeader]: config.apiKey, accept: "application/json" };
  const hit = await getJson(`${config.onchainBase}${path}`, headers, fresh);
  return { ...hit, source: "coingecko", fellBack: false };
}

export async function getMarketQuote(mint: string, fresh = false): Promise<MarketQuote | null> {
  const config = coinGeckoConfig();
  const headers: Record<string, string> = { accept: "application/json" };
  if (config.hasKey) headers[config.keyHeader] = config.apiKey;
  const url =
    `${config.marketBase}/simple/token_price/solana` +
    `?contract_addresses=${encodeURIComponent(mint)}` +
    `&vs_currencies=usd&include_market_cap=true&include_24hr_vol=true`;
  try {
    const hit = await getJson(url, headers, fresh);
    if (hit.status === 429) return null;
    if (hit.status !== 200) return null;
    const root = hit.json && typeof hit.json === "object" ? (hit.json as Record<string, unknown>) : null;
    const row = root?.[mint];
    if (!row || typeof row !== "object") return null;
    const record = row as Record<string, unknown>;
    return {
      priceUsd: num(record.usd),
      marketCapUsd: num(record.usd_market_cap),
      volume24hUsd: num(record.usd_24h_vol),
    };
  } catch {
    return null;
  }
}
