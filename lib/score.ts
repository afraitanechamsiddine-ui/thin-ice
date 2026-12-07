/**
 * How thick is the ice?
 *
 * The score is 0 to 100. Higher means a sell is less likely to fall through
 * the pool. It is a sketch, not a promise.
 *
 * Four rows, then two optional penalties:
 *   Exit liquidity     0–30   more dollars in the pools
 *   Holder overhang    0–30   top-10 dollars versus those pools (skipped if unread)
 *   Trading vs depth   0–15   24h volume divided by liquidity
 *   Age and routes     0–15   how old the deepest pool is, and how many pools exist
 *
 * An active mint authority subtracts 8. An active freeze authority subtracts 4.
 * A revoked authority adds nothing. Launchpad tokens usually revoke both and
 * can still dump, so “revoked” is not a safety point.
 *
 * Bands, after penalties:
 *   68–100  Thick
 *   40–67   Thin
 *   0–39    Cracking
 *
 * If holders were not read, overhang is left out and the result is capped at
 * 67. The card will not say Thick when it has not seen who is standing on the ice.
 */

import { formatMultiple, formatPct, formatUsd } from "./format";

export const SELL_USD = 1000;
export const THICK_AT = 68;
export const THIN_AT = 40;

export type Verdict = "Thick" | "Thin" | "Cracking";

export type ScoreInput = {
  symbol: string;
  liquidityUsd: number;
  deepestPoolUsd: number;
  volume24hUsd: number | null;
  poolCount: number;
  deepestPoolAgeHours: number | null;
  /** Dollars the top 10 non-pool holders could sell. Null when we could not price them. */
  top10Usd: number | null;
  /** Their share of supply, when we could count them. */
  top10Pct: number | null;
  mintAuthorityActive: boolean;
  freezeAuthorityActive: boolean;
};

export type BreakdownRow = {
  id: string;
  label: string;
  points: number;
  max: number;
  detail: string;
};

export type IceScore = {
  verdict: Verdict | null;
  thickness: number | null;
  confidence: "full" | "partial";
  overhangRatio: number | null;
  volumeToLiquidity: number | null;
  sellImpactPct: number | null;
  sellExceedsPool: boolean;
  sellImpactNote: string;
  headline: string;
  reasons: string[];
  breakdown: BreakdownRow[];
  holdersUnread: boolean;
};

/**
 * Constant-product sketch. Selling `sellUsd` of the token into a pool whose
 * token side is about half the reserve. Impact = sell / (tokenSide + sell).
 * This is not a quote from the DEX.
 */
export function sellImpactPct(sellUsd: number, poolReserveUsd: number): number | null {
  if (!(sellUsd > 0) || !(poolReserveUsd > 0)) return null;
  const tokenSide = poolReserveUsd / 2;
  return (sellUsd / (tokenSide + sellUsd)) * 100;
}

export function overhangRatio(top10Usd: number | null, liquidityUsd: number): number | null {
  if (top10Usd == null || !(liquidityUsd > 0) || top10Usd < 0) return null;
  return top10Usd / liquidityUsd;
}

export function volumeToLiquidity(volume24hUsd: number | null, liquidityUsd: number): number | null {
  if (volume24hUsd == null || !(liquidityUsd > 0) || volume24hUsd < 0) return null;
  return volume24hUsd / liquidityUsd;
}

export function scoreIce(input: ScoreInput): IceScore {
  const ratio = overhangRatio(input.top10Usd, input.liquidityUsd);
  const turnover = volumeToLiquidity(input.volume24hUsd, input.liquidityUsd);
  const impact = sellImpactPct(SELL_USD, input.deepestPoolUsd);
  const exceeds = input.deepestPoolUsd > 0 && input.deepestPoolUsd < SELL_USD;
  const impactNote = sellImpactNote(impact, exceeds);
  const holdersUnread = input.top10Usd == null;

  if (!(input.liquidityUsd > 0) || input.poolCount < 1) {
    return {
      verdict: null,
      thickness: null,
      confidence: "partial",
      overhangRatio: ratio,
      volumeToLiquidity: turnover,
      sellImpactPct: impact,
      sellExceedsPool: exceeds,
      sellImpactNote: impactNote,
      headline: `${label(input)} has no tracked Solana pool with usable liquidity, so there is no exit to measure.`,
      reasons: ["No pool above the dust line showed up, so the score stays blank instead of inventing a verdict."],
      breakdown: [],
      holdersUnread,
    };
  }

  const breakdown: BreakdownRow[] = [
    liquidityRow(input.liquidityUsd),
    overhangRow(ratio, holdersUnread, input.top10Pct),
    turnoverRow(turnover),
    structureRow(input.deepestPoolAgeHours, input.poolCount),
  ];

  const counted = breakdown.filter((row) => row.max > 0);
  const earned = counted.reduce((sum, row) => sum + row.points, 0);
  const possible = counted.reduce((sum, row) => sum + row.max, 0);
  let thickness = possible > 0 ? Math.round((earned / possible) * 100) : 0;

  if (input.mintAuthorityActive) {
    thickness -= 8;
    breakdown.push({
      id: "mint-authority",
      label: "Mint authority",
      points: -8,
      max: 0,
      detail: "Someone can still mint more of this token. That subtracts 8 from the 0–100 score. A revoked mint authority would not have added anything.",
    });
  }
  if (input.freezeAuthorityActive) {
    thickness -= 4;
    breakdown.push({
      id: "freeze-authority",
      label: "Freeze authority",
      points: -4,
      max: 0,
      detail: "Someone can still freeze token accounts. That subtracts 4. A revoked freeze authority adds nothing.",
    });
  }

  thickness = clamp(thickness, 0, 100);
  if (holdersUnread && thickness > THICK_AT - 1) thickness = THICK_AT - 1;

  let verdict = verdictFor(thickness);
  if (holdersUnread && verdict === "Thick") verdict = "Thin";

  const confidence = holdersUnread ? "partial" : "full";
  const headline = buildHeadline(input, verdict, ratio, impact, holdersUnread);

  return {
    verdict,
    thickness,
    confidence,
    overhangRatio: ratio,
    volumeToLiquidity: turnover,
    sellImpactPct: impact,
    sellExceedsPool: exceeds,
    sellImpactNote: impactNote,
    headline,
    reasons: breakdown.map((row) => row.detail),
    breakdown,
    holdersUnread,
  };
}

export function sellImpactNote(pct: number | null, exceedsPool: boolean): string {
  if (pct == null) {
    return "A $1,000 sell could not be sketched because the deepest pool has no USD size.";
  }
  if (exceedsPool) {
    return `The deepest pool is smaller than a $1,000 sell. On a constant-product sketch the impact is about ${pct.toFixed(0)}%, and the order may not fill.`;
  }
  return `A $1,000 sell into the deepest pool moves the price about ${pct.toFixed(1)}% on a constant-product sketch. Concentrated liquidity and bonding curves can be worse.`;
}

function liquidityRow(usd: number): BreakdownRow {
  // $1,000 → 0, $10,000,000 → 30. Log scale, so each extra zero matters less.
  const t = (Math.log10(Math.max(usd, 1)) - 3) / 4;
  const points = clamp(Math.round(t * 30), 0, 30);
  return {
    id: "liquidity",
    label: "Exit liquidity",
    points,
    max: 30,
    detail: `${formatUsd(usd)} sits in the tracked pools.`,
  };
}

function overhangRow(ratio: number | null, unread: boolean, top10Pct: number | null): BreakdownRow {
  if (unread || ratio == null) {
    const pct = top10Pct != null ? ` The top 10 are about ${formatPct(top10Pct, 0)} of supply, but that was not priced in dollars.` : "";
    return {
      id: "overhang",
      label: "Holder overhang",
      points: 0,
      max: 0,
      detail: `Not scored, because holder dollars were not read.${pct} The card will not say Thick without this.`,
    };
  }
  // 0.25× → 30 points, 20× → 0. Same log idea as liquidity.
  let points = 0;
  if (ratio <= 0.25) points = 30;
  else if (ratio < 20) {
    const span = Math.log10(20) - Math.log10(0.25);
    const t = (Math.log10(ratio) - Math.log10(0.25)) / span;
    points = clamp(Math.round((1 - t) * 30), 0, 30);
  }
  return {
    id: "overhang",
    label: "Holder overhang",
    points,
    max: 30,
    detail: `The top 10 non-pool wallets hold about ${formatMultiple(ratio)} the liquidity.`,
  };
}

function turnoverRow(ratio: number | null): BreakdownRow {
  if (ratio == null) {
    return {
      id: "turnover",
      label: "Trading vs depth",
      points: 0,
      max: 0,
      detail: "24h volume was missing, so trading-versus-depth was left out instead of scored as calm.",
    };
  }
  let points = 4;
  let detail = `24h volume is ${formatMultiple(ratio)} liquidity. That is violent churn, and a market sell moves the price.`;
  if (ratio < 0.02) {
    points = 3;
    detail = `24h volume is only ${formatMultiple(ratio)} liquidity. The pool is quiet, so an exit has little flow to hide in.`;
  } else if (ratio < 0.15) {
    points = 7;
    detail = `24h volume is ${formatMultiple(ratio)} liquidity. There is some flow, not a deep market.`;
  } else if (ratio <= 2) {
    points = 15;
    detail = `24h volume is ${formatMultiple(ratio)} liquidity. Enough flow that a small exit can be patient.`;
  } else if (ratio <= 8) {
    points = 9;
    detail = `24h volume is ${formatMultiple(ratio)} liquidity. Busy, and slippage climbs with size.`;
  }
  return { id: "turnover", label: "Trading vs depth", points, max: 15, detail };
}

function structureRow(ageHours: number | null, poolCount: number): BreakdownRow {
  let agePoints = 4;
  let ageText = "The deepest pool's age was not reported, so it earns a middle mark rather than an “established” one.";
  if (ageHours != null) {
    if (ageHours < 2) {
      agePoints = 0;
      ageText = "The deepest pool is under 2 hours old.";
    } else if (ageHours < 24) {
      agePoints = 3;
      ageText = "The deepest pool is under a day old.";
    } else if (ageHours < 72) {
      agePoints = 7;
      ageText = "The deepest pool is a few days old.";
    } else if (ageHours < 24 * 14) {
      agePoints = 10;
      ageText = "The deepest pool is under two weeks old.";
    } else {
      agePoints = 12;
      ageText = "The deepest pool is more than two weeks old.";
    }
  }
  const extra = poolCount <= 1 ? 0 : poolCount === 2 ? 2 : 3;
  const routeText =
    poolCount <= 1 ? "There is one pool to leave through." : `There are ${poolCount} pools with more than dust.`;
  return {
    id: "structure",
    label: "Age and routes",
    points: Math.min(15, agePoints + extra),
    max: 15,
    detail: `${ageText} ${routeText}`,
  };
}

function buildHeadline(
  input: ScoreInput,
  verdict: Verdict,
  ratio: number | null,
  impact: number | null,
  holdersUnread: boolean,
): string {
  const name = label(input);
  const liq = formatUsd(input.liquidityUsd);
  if (holdersUnread) {
    if (input.top10Pct != null) {
      return `${name} has ${liq} of exit liquidity. The top 10 hold about ${formatPct(input.top10Pct, 0)} of supply, but that was not turned into dollars, so this stays ${verdict} and will not say Thick.`;
    }
    if (verdict === "Cracking") {
      return `${name} has only ${liq} of exit liquidity. The biggest wallets were not read, and the pool is already small enough to call the ice Cracking.`;
    }
    return `${name} has ${liq} in tracked pools, but the biggest wallets were not read. This stays ${verdict} until overhang is measured. It will not say Thick.`;
  }
  const times = formatMultiple(ratio);
  const move = impact == null ? "" : ` A $1,000 sell into the deepest pool is about a ${impact.toFixed(1)}% move on a simple sketch.`;
  if (verdict === "Thick") {
    return `${name} looks Thick. Pools hold ${liq}, and the top 10 non-pool wallets hold about ${times} that.${move}`;
  }
  if (verdict === "Thin") {
    return `${name} looks Thin. You can get out, but not in size: pools hold ${liq} and the top 10 hold about ${times} that.`;
  }
  return `${name} looks Cracking. The top 10 hold about ${times} the ${liq} of liquidity underneath them.`;
}

function verdictFor(thickness: number): Verdict {
  if (thickness >= THICK_AT) return "Thick";
  if (thickness >= THIN_AT) return "Thin";
  return "Cracking";
}

function label(input: ScoreInput): string {
  const symbol = input.symbol?.trim();
  return symbol ? symbol : "This coin";
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
