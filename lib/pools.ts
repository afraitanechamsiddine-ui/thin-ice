/**
 * Turn CoinGecko / GeckoTerminal JSON:API payloads into plain objects.
 * Field names match what those APIs returned when this was written
 * (pool reserve_in_usd, volume_usd.h24, ohlcv_list, top_holders).
 */

import { hoursSince } from "./format";
import type { HolderInput } from "./holders";
import { asRecord, num, str } from "./json";

/** Quote assets. In a TOKEN/SOL pool the subject is the other side. */
export const QUOTE_MINTS = new Set([
  "So11111111111111111111111111111111111111112", // wSOL
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", // mSOL
  "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", // JitoSOL
  "bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1", // bSOL
  "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs", // Wormhole WETH
  "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh", // Wormhole WBTC
]);

export type ParsedToken = {
  address: string;
  name: string;
  symbol: string;
  decimals: number | null;
  imageUrl: string | null;
  coingeckoId: string | null;
  priceUsd: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  totalReserveUsd: number | null;
  volume24hUsd: number | null;
  normalizedSupply: number | null;
};

export type ParsedPool = {
  address: string;
  name: string;
  dex: string | null;
  reserveUsd: number | null;
  volume24hUsd: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  createdAt: string | null;
  priceChange24hPct: number | null;
  baseMint: string | null;
  quoteMint: string | null;
  basePriceUsd: number | null;
  quotePriceUsd: number | null;
  baseSymbol: string | null;
  quoteSymbol: string | null;
};

export type TrendingPick = {
  poolAddress: string;
  name: string;
  dex: string | null;
  mint: string;
  symbol: string;
  reserveUsd: number | null;
  priceChange24hPct: number | null;
  ageHours: number | null;
};

export function mintFromRef(id: string | null | undefined): string | null {
  if (!id) return null;
  const splitAt = id.indexOf("_");
  if (splitAt <= 0) return null;
  const mint = id.slice(splitAt + 1);
  return mint.length > 0 ? mint : null;
}

export function subjectMint(base: string | null, quote: string | null): string | null {
  const baseIsQuote = !!base && QUOTE_MINTS.has(base);
  const quoteIsQuote = !!quote && QUOTE_MINTS.has(quote);
  if (base && quote && baseIsQuote && !quoteIsQuote) return quote;
  if (base && !baseIsQuote) return base;
  if (quote && !quoteIsQuote) return quote;
  return base || quote;
}

export function parseTokenPayload(json: unknown): ParsedToken | null {
  const data = asRecord(asRecord(json)?.data);
  const attributes = asRecord(data?.attributes);
  if (!attributes) return null;
  const address = str(attributes.address);
  if (!address) return null;
  const volume = asRecord(attributes.volume_usd);
  return {
    address,
    name: str(attributes.name) ?? "Unknown token",
    symbol: str(attributes.symbol) ?? "?",
    decimals: num(attributes.decimals),
    imageUrl: str(attributes.image_url),
    coingeckoId: str(attributes.coingecko_coin_id),
    priceUsd: num(attributes.price_usd),
    fdvUsd: num(attributes.fdv_usd),
    marketCapUsd: num(attributes.market_cap_usd),
    totalReserveUsd: num(attributes.total_reserve_in_usd),
    volume24hUsd: num(volume?.h24),
    normalizedSupply: num(attributes.normalized_total_supply),
  };
}

export function parsePoolList(json: unknown): ParsedPool[] {
  const root = asRecord(json);
  const data = root?.data;
  const list = Array.isArray(data) ? data : data ? [data] : [];
  const included = indexIncluded(root?.included);
  return list.map((entry) => parsePool(entry, included)).filter((pool): pool is ParsedPool => pool != null);
}

export function parseTrending(json: unknown, now = Date.now()): TrendingPick[] {
  const picks: TrendingPick[] = [];
  for (const pool of parsePoolList(json)) {
    const mint = subjectMint(pool.baseMint, pool.quoteMint);
    if (!mint) continue;
    const subjectIsBase = mint === pool.baseMint;
    const symbol = (subjectIsBase ? pool.baseSymbol : pool.quoteSymbol) ?? symbolFromName(pool.name, subjectIsBase);
    picks.push({
      poolAddress: pool.address,
      name: pool.name,
      dex: pool.dex,
      mint,
      symbol,
      reserveUsd: pool.reserveUsd,
      priceChange24hPct: pool.priceChange24hPct,
      ageHours: hoursSince(pool.createdAt, now),
    });
  }
  return picks;
}

/** Hourly closes, oldest first. The API list is newest first. */
export function parseOhlcvCloses(json: unknown): number[] {
  const attributes = asRecord(asRecord(asRecord(json)?.data)?.attributes);
  const list = attributes?.ohlcv_list;
  if (!Array.isArray(list)) return [];
  const closes: number[] = [];
  for (const row of list) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const close = num(row[4]);
    if (close != null && close > 0) closes.push(close);
  }
  closes.reverse();
  return closes.slice(-24);
}

/**
 * CoinGecko top holders. `percentage` is a percent (31.00 means 31%), matching
 * the Analyst-plan example. When supply is known we rebuild the token amount
 * from that percent so it lines up with the mint account.
 */
export function parseTopHolders(json: unknown, supplyUi: number | null): HolderInput[] {
  const attributes = asRecord(asRecord(asRecord(json)?.data)?.attributes);
  const holders = attributes?.holders;
  if (!Array.isArray(holders)) return [];
  const parsed: HolderInput[] = [];
  for (const entry of holders) {
    const row = asRecord(entry);
    if (!row) continue;
    const address = str(row.address);
    if (!address) continue;
    const percentage = num(row.percentage);
    const amount = num(row.amount);
    let amountUi: number | null = null;
    if (supplyUi != null && supplyUi > 0 && percentage != null && percentage >= 0) {
      amountUi = (percentage / 100) * supplyUi;
    } else if (amount != null && amount > 0) {
      amountUi = amount;
    }
    if (amountUi == null || !(amountUi > 0)) continue;
    parsed.push({
      address,
      amountUi,
      usd: num(row.value),
      label: str(row.label),
    });
  }
  return parsed;
}

/** True when the other side of the pool is SOL or a stablecoin — a real exit, not another meme. */
export function isExitPool(pool: ParsedPool, mint: string): boolean {
  const other = pool.baseMint === mint ? pool.quoteMint : pool.quoteMint === mint ? pool.baseMint : null;
  return other != null && QUOTE_MINTS.has(other);
}

export function priceForMint(pool: ParsedPool, mint: string): number | null {
  if (pool.baseMint === mint) return pool.basePriceUsd;
  if (pool.quoteMint === mint) return pool.quotePriceUsd;
  return null;
}

function parsePool(entry: unknown, included: Map<string, Record<string, unknown>>): ParsedPool | null {
  const record = asRecord(entry);
  const attributes = asRecord(record?.attributes);
  if (!attributes) return null;
  const address = str(attributes.address);
  if (!address) return null;
  const relationships = asRecord(record?.relationships);
  const baseId = str(asRecord(asRecord(relationships?.base_token)?.data)?.id);
  const quoteId = str(asRecord(asRecord(relationships?.quote_token)?.data)?.id);
  const dexId = str(asRecord(asRecord(relationships?.dex)?.data)?.id);
  const change = asRecord(attributes.price_change_percentage);
  const volume = asRecord(attributes.volume_usd);
  return {
    address,
    name: str(attributes.name) ?? "Pool",
    dex: dexLabel(dexId, included),
    reserveUsd: num(attributes.reserve_in_usd),
    volume24hUsd: num(volume?.h24),
    fdvUsd: num(attributes.fdv_usd),
    marketCapUsd: num(attributes.market_cap_usd),
    createdAt: str(attributes.pool_created_at),
    priceChange24hPct: num(change?.h24),
    baseMint: mintFromRef(baseId),
    quoteMint: mintFromRef(quoteId),
    basePriceUsd: num(attributes.base_token_price_usd),
    quotePriceUsd: num(attributes.quote_token_price_usd),
    baseSymbol: symbolFromIncluded(baseId, included),
    quoteSymbol: symbolFromIncluded(quoteId, included),
  };
}

function indexIncluded(value: unknown): Map<string, Record<string, unknown>> {
  const map = new Map<string, Record<string, unknown>>();
  if (!Array.isArray(value)) return map;
  for (const entry of value) {
    const record = asRecord(entry);
    const id = str(record?.id);
    if (id && record) map.set(id, record);
  }
  return map;
}

function symbolFromIncluded(id: string | null, included: Map<string, Record<string, unknown>>): string | null {
  if (!id) return null;
  const attributes = asRecord(included.get(id)?.attributes);
  return str(attributes?.symbol);
}

function dexLabel(id: string | null, included: Map<string, Record<string, unknown>>): string | null {
  if (!id) return null;
  const match = [...included.values()].find((entry) => entry.id === id || entry.id === `solana_${id}`);
  const named = str(asRecord(match?.attributes)?.name);
  if (named) return named;
  return id.slice(0, 1).toUpperCase() + id.slice(1);
}

function symbolFromName(name: string, subjectIsBase: boolean): string {
  const parts = name.split("/").map((part) => part.trim()).filter(Boolean);
  if (parts.length >= 2) return subjectIsBase ? parts[0] : parts[1];
  return parts[0] || "?";
}
