/** The shape the card renders. Built on the server, drawn in the browser. No secrets. */

export type Verdict = "Thick" | "Thin" | "Cracking";

export type SourceNote = {
  name: string;
  ok: boolean;
  detail: string;
};

export type BreakdownRow = {
  id: string;
  label: string;
  points: number;
  max: number;
  detail: string;
};

export type Analysis = {
  mint: string;
  /** Set when the user pasted a pool address or a token account and we followed it to the mint. */
  redirectedFrom: string | null;
  token: {
    name: string;
    symbol: string;
    decimals: number | null;
    imageUrl: string | null;
    priceUsd: number | null;
    poolPriceUsd: number | null;
    marketPriceUsd: number | null;
    marketCapUsd: number | null;
    fdvUsd: number | null;
    coingeckoId: string | null;
    priceGapNote: string | null;
  };
  supply: {
    uiAmount: number | null;
    source: "solana-rpc" | "coingecko" | "unknown";
    coinGeckoAgrees: boolean | null;
  };
  authorities: {
    read: boolean;
    mintAuthority: string | null;
    freezeAuthority: string | null;
    tokenProgram: string | null;
  };
  liquidity: {
    totalUsd: number;
    poolCount: number;
    /** False when every pool is paired with another risky token, not SOL or a stablecoin. */
    quotedExit: boolean;
    volume24hUsd: number;
    volumeToLiquidity: number | null;
    primaryPool: null | {
      address: string;
      name: string;
      dex: string | null;
      createdAt: string | null;
      ageHours: number | null;
      reserveUsd: number;
      priceChange24hPct: number | null;
    };
    sellImpact: {
      usd: number;
      priceImpactPct: number | null;
      exceedsPool: boolean;
      note: string;
    };
    liquidityChangeNote: string;
    sparkline: number[];
  };
  holders: {
    source: "coingecko" | "solana-rpc" | "unavailable";
    known: boolean;
    top10PctOfSupply: number | null;
    top10Usd: number | null;
    overhangRatio: number | null;
    excludedPoolLikePct: number | null;
    rows: Array<{
      address: string;
      pct: number;
      usd: number | null;
      poolLike: boolean;
      label: string | null;
    }>;
    note: string;
    crossCheck: string | null;
  };
  score: {
    verdict: Verdict | null;
    thickness: number | null;
    confidence: "full" | "partial";
    headline: string;
    reasons: string[];
    breakdown: BreakdownRow[];
    holdersUnread: boolean;
  };
  doesNotTellYou: string[];
  sources: SourceNote[];
  fetchedAt: string;
  cached: boolean;
};

export type TrendingPool = {
  poolAddress: string;
  name: string;
  dex: string | null;
  mint: string;
  symbol: string;
  reserveUsd: number | null;
  priceChange24hPct: number | null;
  ageHours: number | null;
};

export type TrendingResponse = {
  list: "trending" | "new";
  pools: TrendingPool[];
  source: string;
  fetchedAt: string;
  cached: boolean;
};
