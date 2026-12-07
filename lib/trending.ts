import { coinGeckoConfig } from "./config";
import { RateLimitError } from "./errors";
import { getOnchain, type OnchainHit } from "./coingecko";
import { parseTrending } from "./pools";
import type { TrendingResponse } from "./types";

export async function loadTrending(list: "trending" | "new", fresh = false): Promise<TrendingResponse> {
  const path =
    list === "new"
      ? "/networks/solana/new_pools?include=base_token,quote_token,dex&page=1"
      : "/networks/solana/trending_pools?include=base_token,quote_token,dex&page=1";
  let hit: OnchainHit;
  try {
    hit = await getOnchain(path, fresh);
  } catch (error) {
    if (error instanceof RateLimitError) throw error;
    throw error;
  }
  if (hit.status === 429) {
    throw new RateLimitError("CoinGecko is rate-limiting the pool list. The mint box still works. Wait a minute and refresh.");
  }
  if (hit.status !== 200) {
    throw new Error(`The pool list returned ${hit.status}. Paste a mint anyway.`);
  }
  const config = coinGeckoConfig();
  const source = hit.fellBack
    ? "GeckoTerminal public API (CoinGecko on-chain did not answer)"
    : hit.source === "coingecko"
      ? `CoinGecko on-chain (${config.plan})`
      : "GeckoTerminal public API";
  return {
    list,
    pools: parseTrending(hit.json).slice(0, 8),
    source,
    fetchedAt: new Date().toISOString(),
    cached: hit.cached,
  };
}
