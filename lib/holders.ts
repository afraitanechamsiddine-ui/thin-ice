/**
 * Separate "the pool itself" from "wallets that could dump".
 *
 * getTokenLargestAccounts and CoinGecko's top holders both count the pool
 * vault, which is often the single biggest account. That pile is the ice,
 * not a person standing on it. We set those accounts aside before measuring overhang.
 *
 * Two signals, both imperfect:
 *   - A label from CoinGecko that names a pool, vault, or AMM.
 *   - A USD balance within 12% of a pool's reserve, or of half of it
 *     (a 50/50 pool holds about half its USD value in the token).
 *     The size check only runs on the two largest accounts, so a mid-list
 *     wallet that happens to match is kept.
 *
 * If fewer than three real holders remain and none of them holds at least 1%
 * of supply, we refuse to score overhang as zero. "We could not see them" is
 * not the same as "they are small".
 */

export type HolderInput = {
  address: string;
  amountUi: number;
  /** Upstream USD value, when the source already priced the row. */
  usd: number | null;
  label: string | null;
};

export type HolderRow = {
  address: string;
  amountUi: number;
  pct: number;
  usd: number | null;
  poolLike: boolean;
  label: string | null;
};

export type HolderPicture = {
  known: boolean;
  top10Pct: number | null;
  top10Usd: number | null;
  excludedPct: number;
  /** Real holders first (up to 10), then up to two excluded examples. */
  rows: HolderRow[];
  note: string;
};

const VENUE_LABEL = /pool|raydium|orca|meteora|pumpswap|bonding curve|liquidity|vault|\blp\b|\bamm\b/i;

export function classifyHolders(args: {
  holders: HolderInput[];
  supplyUi: number | null;
  priceUsd: number | null;
  /** USD reserves of the pools we are treating as exit liquidity. */
  poolReservesUsd: number[];
}): HolderPicture {
  const supply = args.supplyUi != null && args.supplyUi > 0 ? args.supplyUi : null;
  const price = args.priceUsd != null && args.priceUsd > 0 ? args.priceUsd : null;

  const sorted = mergeByAddress(args.holders)
    .filter((holder) => holder.address && Number.isFinite(holder.amountUi) && holder.amountUi > 0)
    .sort((a, b) => b.amountUi - a.amountUi);

  const decorated: HolderRow[] = sorted.map((holder, index) => {
    const pct = supply ? (holder.amountUi / supply) * 100 : 0;
    const usd = holder.usd != null && holder.usd >= 0 ? holder.usd : price ? holder.amountUi * price : null;
    const labeledVenue = holder.label != null && VENUE_LABEL.test(holder.label);
    const sizedLikePool = index < 2 && usd != null && matchesReserve(usd, args.poolReservesUsd);
    return {
      address: holder.address,
      amountUi: holder.amountUi,
      pct,
      usd,
      poolLike: labeledVenue || sizedLikePool,
      label: holder.label,
    };
  });

  const excluded = decorated.filter((row) => row.poolLike);
  const real = decorated.filter((row) => !row.poolLike);
  const top10 = real.slice(0, 10);
  const excludedPct = excluded.reduce((sum, row) => sum + row.pct, 0);
  const top10Pct = supply ? top10.reduce((sum, row) => sum + row.pct, 0) : null;
  const priced = top10.every((row) => row.usd != null);
  const top10Usd = priced ? top10.reduce((sum, row) => sum + (row.usd ?? 0), 0) : null;

  let known = supply != null && top10.length > 0 && (top10Pct == null || top10Pct <= 100.5);
  if (known && top10.length < 3 && (top10[0]?.pct ?? 0) < 1) known = false;
  if (top10Pct != null && top10Pct > 100.5) known = false;

  const note = noteFor({ known, excluded, real, top10Pct, supply });
  const rows = [...top10.slice(0, 8), ...excluded.slice(0, 2)];

  return {
    known,
    top10Pct: known ? top10Pct : top10Pct,
    top10Usd: known ? top10Usd : null,
    excludedPct,
    rows,
    note,
  };
}

function mergeByAddress(holders: HolderInput[]): HolderInput[] {
  const merged = new Map<string, HolderInput>();
  for (const holder of holders) {
    const existing = merged.get(holder.address);
    if (!existing) {
      merged.set(holder.address, { ...holder });
      continue;
    }
    existing.amountUi += holder.amountUi;
    if (existing.usd != null && holder.usd != null) existing.usd += holder.usd;
    else existing.usd = existing.usd ?? holder.usd;
    if (!existing.label && holder.label) existing.label = holder.label;
  }
  return [...merged.values()];
}

function matchesReserve(usd: number, reserves: number[]): boolean {
  for (const reserve of reserves) {
    if (!(reserve >= 500) || !(usd > 0)) continue;
    if (within(usd, reserve / 2, 0.12) || within(usd, reserve, 0.12)) return true;
  }
  return false;
}

function within(value: number, target: number, tolerance: number): boolean {
  if (!(target > 0)) return false;
  return Math.abs(value - target) / target <= tolerance;
}

function noteFor(args: {
  known: boolean;
  excluded: HolderRow[];
  real: HolderRow[];
  top10Pct: number | null;
  supply: number | null;
}): string {
  const excludedText =
    args.excluded.length > 0
      ? ` Set aside ${args.excluded.length} account${args.excluded.length === 1 ? "" : "s"} that look like pool vaults (${args.excluded.reduce((sum, row) => sum + row.pct, 0).toFixed(1)}% of supply). Those coins are the ice, not the crowd.`
      : "";
  if (args.supply == null) {
    return `Supply was missing, so holder percentages were not scored.${excludedText}`;
  }
  if (args.top10Pct != null && args.top10Pct > 100.5) {
    return `Holder balances added up to more than the supply, so overhang was not scored.${excludedText}`;
  }
  if (!args.known && args.real.length === 0) {
    return `Every large account looked like a pool vault, so overhang is unclear rather than zero.${excludedText}`;
  }
  if (!args.known) {
    return `Not enough non-pool holders were visible to score overhang.${excludedText}`;
  }
  return `Top 10 excludes pool-like accounts.${excludedText}`;
}
