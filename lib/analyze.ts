/**
 * One read of a mint: CoinGecko pools + market price, Solana mint account,
 * holders from CoinGecko (Analyst key) and/or getTokenLargestAccounts.
 * The browser calls this through /api/analyze so keys stay on the server.
 */

import { normalizeAddress } from "./address";
import { readCache, writeCache } from "./cache";
import { getMarketQuote, getOnchain, getTopHolders } from "./coingecko";
import { coinGeckoConfig } from "./config";
import { DOES_NOT_TELL_YOU, LIQUIDITY_CHANGE_NOTE } from "./copy";
import { NotFoundError, RateLimitError, UserInputError } from "./errors";
import { formatPct, formatUsd, hoursSince } from "./format";
import { classifyHolders, type HolderPicture } from "./holders";
import { rateLimitMessage } from "./http";
import {
  isExitPool,
  parseOhlcvCloses,
  parsePoolList,
  parseTokenPayload,
  parseTopHolders,
  priceForMint,
  QUOTE_MINTS,
  subjectMint,
  type ParsedPool,
  type ParsedToken,
} from "./pools";
import { scoreIce, SELL_USD } from "./score";
import { readChainAccount, readLargestHolders, type ChainRead, type LargestAccount } from "./solana";
import type { Analysis, SourceNote } from "./types";

const ANALYSIS_TTL_MS = 45_000;
const MIN_POOL_USD = 50;

export async function analyzeToken(raw: string, options: { fresh?: boolean; depth?: number } = {}): Promise<Analysis> {
  const address = normalizeAddress(raw);
  if (!address) {
    throw new UserInputError("That does not look like a Solana address. Paste a mint, or a Solscan / GeckoTerminal link.");
  }

  const fresh = options.fresh === true;
  const depth = options.depth ?? 0;
  const cacheKey = `analysis:v3:${address}`;
  if (!fresh) {
    const hit = readCache<Analysis>(cacheKey);
    if (hit) return { ...hit, cached: true };
  }

  // The mint read and the market reads start together. A pasted token account
  // still follows the mint, and the extra lookups for that rare case just 404.
  const chainPromise = readChainAccount(address);
  const tokenPromise = getOnchain(`/networks/solana/tokens/${encodeURIComponent(address)}`, fresh);
  const poolsPromise = getOnchain(
    `/networks/solana/tokens/${encodeURIComponent(address)}/pools?include=base_token,quote_token,dex&page=1`,
    fresh,
  );
  const marketPromise = getMarketQuote(address, fresh);

  const chain = await chainPromise;
  if (chain.kind === "token-account" && chain.mint && chain.mint !== address && depth < 2) {
    const followed = await analyzeToken(chain.mint, { fresh, depth: depth + 1 });
    const redirected = { ...followed, redirectedFrom: followed.redirectedFrom ?? address, cached: false };
    writeCache(cacheKey, redirected, ANALYSIS_TTL_MS);
    return redirected;
  }

  const [tokenHit, poolsHit, market] = await Promise.all([tokenPromise, poolsPromise, marketPromise]);

  let token = tokenHit.status === 200 ? parseTokenPayload(tokenHit.json) : null;
  let pools = poolsHit.status === 200 ? parsePoolList(poolsHit.json) : [];

  // A 429 with an empty pool list is not "this coin has no liquidity".
  if (poolsHit.status === 429 && pools.length === 0) {
    throw new RateLimitError(rateLimitMessage("CoinGecko"));
  }

  if (!token && pools.length === 0 && depth < 2) {
    const poolHit = await getOnchain(
      `/networks/solana/pools/${encodeURIComponent(address)}?include=base_token,quote_token,dex`,
      fresh,
    );
    if (poolHit.status === 429) {
      throw new RateLimitError(rateLimitMessage("CoinGecko"));
    }
    const listed = poolHit.status === 200 ? parsePoolList(poolHit.json) : [];
    const subject = listed[0] ? subjectMint(listed[0].baseMint, listed[0].quoteMint) : null;
    if (subject && subject !== address) {
      const followed = await analyzeToken(subject, { fresh, depth: depth + 1 });
      const redirected = { ...followed, redirectedFrom: followed.redirectedFrom ?? address, cached: false };
      writeCache(cacheKey, redirected, ANALYSIS_TTL_MS);
      return redirected;
    }
  }

  if (!token && pools.length === 0 && chain.kind !== "mint") {
    throw new NotFoundError(
      "Nothing on Solana or CoinGecko matched that address. Paste a token mint or a pool address.",
    );
  }

  const analysis = await assemble({
    mint: address,
    token,
    pools,
    chain,
    market,
    fresh,
    poolSource: tokenHit.source,
    poolsFellBack: tokenHit.fellBack || poolsHit.fellBack,
    marketOk: market?.priceUsd != null,
  });
  writeCache(cacheKey, analysis, ANALYSIS_TTL_MS);
  return analysis;
}

async function assemble(args: {
  mint: string;
  token: ParsedToken | null;
  pools: ParsedPool[];
  chain: ChainRead;
  market: { priceUsd: number | null; marketCapUsd: number | null; volume24hUsd: number | null } | null;
  fresh: boolean;
  poolSource: "coingecko" | "geckoterminal";
  poolsFellBack: boolean;
  marketOk: boolean;
}): Promise<Analysis> {
  const aboveDust = args.pools
    .filter((pool) => (pool.reserveUsd ?? 0) >= MIN_POOL_USD)
    .sort((a, b) => (b.reserveUsd ?? 0) - (a.reserveUsd ?? 0));
  // Selling into a QI/QCAT pool pays you in QCAT. Exit liquidity is SOL and stables.
  // If the mint itself is SOL or a stable, every pool is already an exit.
  const subjectIsQuote = QUOTE_MINTS.has(args.mint);
  const quoted = subjectIsQuote ? aboveDust : aboveDust.filter((pool) => isExitPool(pool, args.mint));
  const quotedExit = subjectIsQuote || quoted.length > 0;
  const counted = quotedExit ? quoted : aboveDust;
  const primary = counted[0] ?? null;
  const totalUsd = counted.reduce((sum, pool) => sum + (pool.reserveUsd ?? 0), 0);
  const volume24hUsd = counted.reduce((sum, pool) => sum + (pool.volume24hUsd ?? 0), 0);

  const poolPrice = primary ? priceForMint(primary, args.mint) : null;
  const price = poolPrice ?? args.token?.priceUsd ?? args.market?.priceUsd ?? null;
  const supplyUi = args.chain.kind === "mint" && args.chain.supplyUi != null
    ? args.chain.supplyUi
    : args.token?.normalizedSupply ?? null;
  const supplySource = args.chain.kind === "mint" && args.chain.supplyUi != null
    ? "solana-rpc"
    : args.token?.normalizedSupply != null
      ? "coingecko"
      : "unknown";

  const [sparkline, holders] = await Promise.all([
    primary ? loadSparkline(primary, args.mint, args.fresh) : Promise.resolve([]),
    loadHolders({
      mint: args.mint,
      supplyUi,
      priceUsd: price,
      reserves: counted.map((pool) => pool.reserveUsd ?? 0),
      fresh: args.fresh,
    }),
  ]);

  const symbol = args.token?.symbol ?? symbolFromPool(primary, args.mint);
  const name = args.token?.name ?? primary?.name ?? "Unknown token";
  const scored = scoreIce({
    symbol,
    liquidityUsd: totalUsd,
    deepestPoolUsd: primary?.reserveUsd ?? 0,
    volume24hUsd: counted.length > 0 ? volume24hUsd : null,
    poolCount: counted.length,
    deepestPoolAgeHours: hoursSince(primary?.createdAt ?? null),
    top10Usd: holders.picture.known ? holders.picture.top10Usd : null,
    top10Pct: holders.picture.known ? holders.picture.top10Pct : null,
    mintAuthorityActive: args.chain.kind === "mint" && args.chain.mintAuthority != null,
    freezeAuthorityActive: args.chain.kind === "mint" && args.chain.freezeAuthority != null,
  });

  if (holders.disagree) scored.confidence = "partial";
  if (args.chain.kind !== "mint") scored.confidence = "partial";
  if (holders.crossCheck) scored.reasons = [...scored.reasons, holders.crossCheck];

  const sources: SourceNote[] = [
    {
      name: "Pools",
      ok: counted.length > 0,
      detail: args.poolsFellBack
        ? `CoinGecko did not serve pools for this key, so they came from the public GeckoTerminal API (${counted.length} above $${MIN_POOL_USD}).`
        : args.poolSource === "coingecko"
          ? `CoinGecko on-chain pools (${counted.length} above $${MIN_POOL_USD}).`
          : `GeckoTerminal public pools (${counted.length} above $${MIN_POOL_USD}).`,
    },
    {
      name: "Market price",
      ok: args.marketOk,
      detail: args.marketOk
        ? "CoinGecko simple/token_price for Solana."
        : "CoinGecko had no market price for this mint. Pool price is used where it exists.",
    },
    {
      name: "Mint account",
      ok: args.chain.kind === "mint",
      detail:
        args.chain.kind === "mint"
          ? `Solana getAccountInfo. Program ${args.chain.tokenProgram ?? "unknown"}.`
          : args.chain.error
            ? `The mint account was not read (${args.chain.error}).`
            : "This address did not resolve as a mint on the configured RPC.",
    },
    {
      name: "Holders",
      ok: holders.picture.known,
      detail: holders.sourceDetail,
    },
  ];

  return {
    mint: args.mint,
    redirectedFrom: null,
    token: {
      name,
      symbol,
      decimals: args.chain.decimals ?? args.token?.decimals ?? null,
      imageUrl: args.token?.imageUrl ?? null,
      priceUsd: price,
      poolPriceUsd: poolPrice,
      marketPriceUsd: args.market?.priceUsd ?? null,
      marketCapUsd: args.market?.marketCapUsd ?? args.token?.marketCapUsd ?? primary?.marketCapUsd ?? null,
      fdvUsd: args.token?.fdvUsd ?? primary?.fdvUsd ?? null,
      coingeckoId: args.token?.coingeckoId ?? null,
      priceGapNote: priceGapNote(poolPrice, args.market?.priceUsd ?? null),
    },
    supply: {
      uiAmount: supplyUi,
      source: supplySource,
      coinGeckoAgrees: agrees(args.chain.kind === "mint" ? args.chain.supplyUi : null, args.token?.normalizedSupply ?? null),
    },
    authorities: {
      read: args.chain.kind === "mint",
      mintAuthority: args.chain.kind === "mint" ? args.chain.mintAuthority : null,
      freezeAuthority: args.chain.kind === "mint" ? args.chain.freezeAuthority : null,
      tokenProgram: args.chain.tokenProgram,
    },
    liquidity: {
      totalUsd,
      poolCount: counted.length,
      quotedExit,
      volume24hUsd,
      volumeToLiquidity: scored.volumeToLiquidity,
      primaryPool: primary
        ? {
            address: primary.address,
            name: primary.name,
            dex: primary.dex,
            createdAt: primary.createdAt,
            ageHours: hoursSince(primary.createdAt),
            reserveUsd: primary.reserveUsd ?? 0,
            priceChange24hPct: primary.priceChange24hPct,
          }
        : null,
      sellImpact: {
        usd: SELL_USD,
        priceImpactPct: scored.sellImpactPct,
        exceedsPool: scored.sellExceedsPool,
        note: scored.sellImpactNote,
      },
      liquidityChangeNote: LIQUIDITY_CHANGE_NOTE,
      sparkline,
    },
    holders: {
      source: holders.source,
      known: holders.picture.known,
      top10PctOfSupply: holders.picture.known ? holders.picture.top10Pct : null,
      top10Usd: holders.picture.known ? holders.picture.top10Usd : null,
      overhangRatio: scored.overhangRatio,
      excludedPoolLikePct: holders.picture.excludedPct > 0 ? holders.picture.excludedPct : null,
      rows: holders.picture.rows.map((row) => ({
        address: row.address,
        pct: row.pct,
        usd: row.usd,
        poolLike: row.poolLike,
        label: row.label,
      })),
      note: holders.picture.note,
      crossCheck: holders.crossCheck,
    },
    score: {
      verdict: scored.verdict,
      thickness: scored.thickness,
      confidence: scored.confidence,
      headline: scored.headline,
      reasons: scored.reasons,
      breakdown: scored.breakdown,
      holdersUnread: scored.holdersUnread,
    },
    doesNotTellYou: DOES_NOT_TELL_YOU,
    sources,
    fetchedAt: new Date().toISOString(),
    cached: false,
  };
}

async function loadSparkline(pool: ParsedPool, mint: string, fresh: boolean): Promise<number[]> {
  const side = pool.quoteMint === mint && pool.baseMint !== mint ? "quote" : "base";
  try {
    const hit = await getOnchain(
      `/networks/solana/pools/${encodeURIComponent(pool.address)}/ohlcv/hour?aggregate=1&limit=24&currency=usd&token=${side}`,
      fresh,
    );
    if (hit.status !== 200) return [];
    return parseOhlcvCloses(hit.json);
  } catch {
    return [];
  }
}

async function loadHolders(args: {
  mint: string;
  supplyUi: number | null;
  priceUsd: number | null;
  reserves: number[];
  fresh: boolean;
}): Promise<{
  picture: HolderPicture;
  source: Analysis["holders"]["source"];
  sourceDetail: string;
  crossCheck: string | null;
  disagree: boolean;
}> {
  const config = coinGeckoConfig();
  let coinGecko: HolderPicture | null = null;
  let coinGeckoDetail = "";
  if (config.hasKey && config.plan === "pro") {
    try {
      const hit = await getTopHolders(args.mint, args.fresh);
      if (hit && hit.status === 200) {
        coinGecko = classifyHolders({
          holders: parseTopHolders(hit.json, args.supplyUi),
          supplyUi: args.supplyUi,
          priceUsd: args.priceUsd,
          poolReservesUsd: args.reserves,
        });
        coinGeckoDetail = "CoinGecko top holders (beta, Analyst plan or above).";
      } else {
        coinGeckoDetail = `CoinGecko top holders returned ${hit?.status ?? "no response"}.`;
      }
    } catch (error) {
      coinGeckoDetail = error instanceof Error ? error.message : "CoinGecko top holders failed.";
    }
  } else {
    coinGeckoDetail = "CoinGecko top holders stay off until COINGECKO_PLAN=pro and an Analyst key are set.";
  }

  const rpc = await readLargestHolders(args.mint);
  let chain: HolderPicture | null = null;
  let unresolvedOwners = false;
  if (rpc.ok) {
    unresolvedOwners = rpc.accounts.some((account) => account.owner == null);
    chain = classifyHolders({
      holders: rpc.accounts.map((account) => toRpcHolder(account)),
      supplyUi: args.supplyUi,
      priceUsd: args.priceUsd,
      poolReservesUsd: args.reserves,
    });
  }

  const cross = comparePictures(coinGecko, chain);
  if (coinGecko?.known) {
    const note = [coinGecko.note, coinGeckoDetail, rpc.ok ? "" : rpc.explanation, unresolvedOwners ? "Some rows are token accounts; the wallet was not resolved." : ""]
      .filter(Boolean)
      .join(" ");
    return {
      picture: { ...coinGecko, note },
      source: "coingecko",
      sourceDetail: coinGeckoDetail,
      crossCheck: cross.text,
      disagree: cross.disagree,
    };
  }
  if (chain?.known) {
    const note = [
      chain.note,
      `Counted with getTokenLargestAccounts on ${rpc.ok ? rpc.host : "the RPC"}.`,
      unresolvedOwners ? "Some rows are token accounts; the wallet was not resolved." : "",
      coinGeckoDetail,
    ]
      .filter(Boolean)
      .join(" ");
    return {
      picture: { ...chain, note },
      source: "solana-rpc",
      sourceDetail: `Solana getTokenLargestAccounts on ${rpc.ok ? rpc.host : "the RPC"}.`,
      crossCheck: cross.text,
      disagree: cross.disagree,
    };
  }

  const explanation = rpc.ok
    ? chain?.note ?? "The chain returned holders, but not enough non-pool balances to score."
    : rpc.explanation;
  return {
    picture: {
      known: false,
      top10Pct: null,
      top10Usd: null,
      excludedPct: chain?.excludedPct ?? coinGecko?.excludedPct ?? 0,
      rows: chain?.rows ?? coinGecko?.rows ?? [],
      note: "The biggest wallets were not read, so overhang is not scored. The public Solana endpoint does not serve that list, and CoinGecko's holder endpoint needs an Analyst key. Without them, this card will not say Thick.",
    },
    source: "unavailable",
    sourceDetail: [explanation, coinGeckoDetail].filter(Boolean).join(" "),
    crossCheck: null,
    disagree: false,
  };
}

function toRpcHolder(account: LargestAccount): { address: string; amountUi: number; usd: null; label: string | null } {
  return {
    address: account.owner ?? account.address,
    amountUi: account.amountUi,
    usd: null,
    label: account.owner ? null : "token account",
  };
}

function comparePictures(
  coinGecko: HolderPicture | null,
  chain: HolderPicture | null,
): { text: string | null; disagree: boolean } {
  if (!coinGecko?.known || !chain?.known || coinGecko.top10Pct == null || chain.top10Pct == null) {
    return { text: null, disagree: false };
  }
  const diff = Math.abs(coinGecko.top10Pct - chain.top10Pct);
  if (diff >= 8) {
    return {
      disagree: true,
      text: `CoinGecko's filtered top 10 is ${formatPct(coinGecko.top10Pct, 1)} of supply. Solana's largest accounts come to ${formatPct(chain.top10Pct, 1)}. They disagree, so the verdict uses CoinGecko and the reading stays partial.`,
    };
  }
  return {
    disagree: false,
    text: `Solana's largest accounts agree with CoinGecko within ${formatPct(diff, 1)} on the filtered top 10.`,
  };
}

function priceGapNote(pool: number | null, market: number | null): string | null {
  if (pool == null || market == null || pool <= 0 || market <= 0) return null;
  const gap = Math.abs(market - pool) / pool;
  if (gap < 0.05) return `CoinGecko market price ${formatUsd(market)} is within 5% of the pool.`;
  return `CoinGecko market price is ${formatUsd(market)}; the pool is ${formatUsd(pool)} (${Math.round(gap * 100)}% apart). Exit numbers use the pool, because that is what a sell hits.`;
}

function agrees(rpc: number | null, other: number | null): boolean | null {
  if (rpc == null || other == null || rpc <= 0 || other <= 0) return null;
  return Math.abs(rpc - other) / rpc <= 0.02;
}

function symbolFromPool(pool: ParsedPool | null, mint: string): string {
  if (!pool) return mint.slice(0, 4);
  const subjectIsBase = pool.baseMint === mint;
  const named = subjectIsBase ? pool.baseSymbol : pool.quoteSymbol;
  if (named) return named;
  const parts = pool.name.split("/").map((part) => part.trim());
  if (parts.length >= 2) return subjectIsBase ? parts[0] : parts[1];
  return parts[0] || "?";
}
