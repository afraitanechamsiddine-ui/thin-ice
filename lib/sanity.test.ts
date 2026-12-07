import assert from "node:assert/strict";
import test from "node:test";
import { normalizeAddress } from "./address";
import { DOES_NOT_TELL_YOU } from "./copy";
import { formatPct, formatUsd, hoursSince } from "./format";
import { classifyHolders } from "./holders";
import { uiFromRaw } from "./json";
import { isExitPool, parseOhlcvCloses, parseTokenPayload, parseTopHolders, subjectMint, type ParsedPool } from "./pools";
import { scoreIce, sellImpactPct, THICK_AT, THIN_AT } from "./score";
import { shareText } from "./share";
import { explainHolderRpcFailure, parseChainAccount, parseLargestAccounts } from "./solana";
import type { Analysis } from "./types";

const WSOL = "So11111111111111111111111111111111111111112";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const MEME = "8TiMkgvsrat9tM2esko8zVTt99LZLpefUM4SnZaziXaQ";

test("deep pools and a small top 10 read as Thick", () => {
  const score = scoreIce({
    symbol: "DEEP",
    liquidityUsd: 2_000_000,
    deepestPoolUsd: 1_500_000,
    volume24hUsd: 1_000_000,
    poolCount: 4,
    deepestPoolAgeHours: 24 * 30,
    top10Usd: 400_000,
    top10Pct: 12,
    mintAuthorityActive: false,
    freezeAuthorityActive: false,
  });
  assert.equal(score.verdict, "Thick");
  assert.ok(score.thickness != null && score.thickness >= THICK_AT);
  assert.equal(score.holdersUnread, false);
  assert.equal(score.confidence, "full");
  assert.ok(Math.abs((score.overhangRatio ?? 0) - 0.2) < 1e-9);
  assert.doesNotMatch(score.headline, /guaranteed|safe to buy|moon/i);
});

test("a mid-size pool with real overhang reads as Thin", () => {
  const score = scoreIce({
    symbol: "MID",
    liquidityUsd: 80_000,
    deepestPoolUsd: 60_000,
    volume24hUsd: 80_000,
    poolCount: 2,
    deepestPoolAgeHours: 120,
    top10Usd: 200_000,
    top10Pct: 35,
    mintAuthorityActive: false,
    freezeAuthorityActive: false,
  });
  assert.equal(score.verdict, "Thin");
  assert.ok(score.thickness != null && score.thickness >= THIN_AT && score.thickness < THICK_AT);
});

test("a small pool under a large top 10 reads as Cracking", () => {
  const score = scoreIce({
    symbol: "THIN",
    liquidityUsd: 8_000,
    deepestPoolUsd: 8_000,
    volume24hUsd: 160_000,
    poolCount: 1,
    deepestPoolAgeHours: 3,
    top10Usd: 96_000,
    top10Pct: 48,
    mintAuthorityActive: false,
    freezeAuthorityActive: false,
  });
  assert.equal(score.verdict, "Cracking");
  assert.ok(score.thickness != null && score.thickness < THIN_AT);
  assert.match(score.headline, /Cracking/);
});

test("unread holders cannot come out Thick, even on a deep pool", () => {
  const score = scoreIce({
    symbol: "QUIET",
    liquidityUsd: 2_000_000,
    deepestPoolUsd: 1_500_000,
    volume24hUsd: 1_000_000,
    poolCount: 4,
    deepestPoolAgeHours: 24 * 30,
    top10Usd: null,
    top10Pct: null,
    mintAuthorityActive: false,
    freezeAuthorityActive: false,
  });
  assert.notEqual(score.verdict, "Thick");
  assert.equal(score.verdict, "Thin");
  assert.equal(score.holdersUnread, true);
  assert.equal(score.confidence, "partial");
  assert.ok(score.thickness != null && score.thickness <= THICK_AT - 1);
  assert.match(score.headline, /will not say Thick|stays Thin/i);
});

test("no usable pool is not given a verdict", () => {
  const score = scoreIce({
    symbol: "NONE",
    liquidityUsd: 0,
    deepestPoolUsd: 0,
    volume24hUsd: null,
    poolCount: 0,
    deepestPoolAgeHours: null,
    top10Usd: null,
    top10Pct: null,
    mintAuthorityActive: false,
    freezeAuthorityActive: false,
  });
  assert.equal(score.verdict, null);
  assert.equal(score.thickness, null);
});

test("an active mint authority subtracts 8 and a revoked one adds nothing", () => {
  const base = {
    symbol: "MINT",
    liquidityUsd: 2_000_000,
    deepestPoolUsd: 1_500_000,
    volume24hUsd: 1_000_000,
    poolCount: 4,
    deepestPoolAgeHours: 24 * 30,
    top10Usd: 400_000,
    top10Pct: 12,
    freezeAuthorityActive: false,
  };
  const revoked = scoreIce({ ...base, mintAuthorityActive: false });
  const active = scoreIce({ ...base, mintAuthorityActive: true });
  const frozen = scoreIce({ ...base, mintAuthorityActive: false, freezeAuthorityActive: true });
  assert.equal(revoked.thickness! - active.thickness!, 8);
  assert.equal(revoked.thickness! - frozen.thickness!, 4);
  assert.equal(revoked.breakdown.some((row) => row.id === "mint-authority"), false);
  assert.equal(active.breakdown.some((row) => row.id === "mint-authority" && row.points === -8), true);
  assert.ok(active.thickness! < revoked.thickness!);
});

test("a $1,000 sell into a $40,000 pool is about a 4.8% sketch", () => {
  const impact = sellImpactPct(1000, 40_000);
  assert.ok(impact != null);
  assert.ok(Math.abs(impact - 1000 / 21_000 * 100) < 1e-9);
  const score = scoreIce({
    symbol: "SLIP",
    liquidityUsd: 40_000,
    deepestPoolUsd: 40_000,
    volume24hUsd: 20_000,
    poolCount: 1,
    deepestPoolAgeHours: 24 * 20,
    top10Usd: 10_000,
    top10Pct: 8,
    mintAuthorityActive: false,
    freezeAuthorityActive: false,
  });
  assert.match(score.sellImpactNote, /4\.8%/);
  assert.equal(score.sellExceedsPool, false);
});

test("the pool vault is not counted as a holder who could dump", () => {
  const picture = classifyHolders({
    supplyUi: 1_000_000,
    priceUsd: 1,
    poolReservesUsd: [200_000],
    holders: [
      { address: "poolvault111111111111111111111111111111111", amountUi: 100_000, usd: 100_000, label: null },
      { address: "whale1111111111111111111111111111111111111", amountUi: 250_000, usd: 250_000, label: null },
      { address: "raydiumpool1111111111111111111111111111111", amountUi: 20_000, usd: 20_000, label: "Raydium pool" },
      { address: "walletA11111111111111111111111111111111111", amountUi: 40_000, usd: 40_000, label: "deployer" },
      { address: "walletB11111111111111111111111111111111111", amountUi: 30_000, usd: 30_000, label: null },
    ],
  });
  assert.equal(picture.known, true);
  assert.ok(picture.rows.some((row) => row.address.startsWith("whale") && !row.poolLike));
  assert.ok(picture.rows.some((row) => row.label === "Raydium pool" && row.poolLike));
  const whale = picture.rows.find((row) => row.address.startsWith("whale"));
  assert.ok(whale);
  // 100k matches half of the 200k pool, so the biggest account is set aside.
  assert.equal(picture.rows.find((row) => row.address.startsWith("poolvault"))?.poolLike, true);
  assert.ok((picture.top10Pct ?? 0) < 40);
  assert.ok((picture.top10Usd ?? 0) < 400_000);
});

test("a mid-list wallet that happens to match the pool size is kept", () => {
  const picture = classifyHolders({
    supplyUi: 1_000_000,
    priceUsd: 1,
    poolReservesUsd: [200_000],
    holders: [
      { address: "big1111111111111111111111111111111111111111", amountUi: 400_000, usd: 400_000, label: null },
      { address: "second111111111111111111111111111111111111", amountUi: 150_000, usd: 150_000, label: null },
      { address: "third1111111111111111111111111111111111111", amountUi: 100_000, usd: 100_000, label: null },
    ],
  });
  const third = picture.rows.find((row) => row.address.startsWith("third"));
  assert.equal(third?.poolLike, false);
});

test("when every large account looks like a pool, overhang is not scored as zero", () => {
  const picture = classifyHolders({
    supplyUi: 1_000_000,
    priceUsd: 1,
    poolReservesUsd: [200_000],
    holders: [
      { address: "onlyvault11111111111111111111111111111111", amountUi: 100_000, usd: 100_000, label: "Orca vault" },
    ],
  });
  assert.equal(picture.known, false);
  assert.equal(picture.top10Usd, null);
  assert.match(picture.note, /unclear rather than zero/);
});

test("addresses come out of links and CoinGecko ids", () => {
  assert.equal(normalizeAddress(`  ${MEME}  `), MEME);
  assert.equal(normalizeAddress(`https://solscan.io/token/${MEME}?cluster=mainnet`), MEME);
  assert.equal(normalizeAddress(`solana_${MEME}`), MEME);
  assert.equal(normalizeAddress("hello"), null);
  assert.equal(normalizeAddress(""), null);
});

test("a meme-to-meme pool is not counted as exit liquidity", () => {
  const solPool = fakePool({ baseMint: MEME, quoteMint: WSOL });
  const memePool = fakePool({ baseMint: MEME, quoteMint: "QueefMint111111111111111111111111111111111" });
  assert.equal(isExitPool(solPool, MEME), true);
  assert.equal(isExitPool(memePool, MEME), false);
});

test("subject of a TOKEN/SOL pool is the token, not wSOL", () => {
  assert.equal(subjectMint(MEME, WSOL), MEME);
  assert.equal(subjectMint(WSOL, MEME), MEME);
  assert.equal(subjectMint(USDC, WSOL), USDC);
});

test("token, candle, and holder payloads parse the fields the APIs actually send", () => {
  const token = parseTokenPayload({
    data: {
      attributes: {
        address: MEME,
        name: "Quantum Inu",
        symbol: "QI",
        decimals: 6,
        price_usd: "0.000876",
        normalized_total_supply: "952605709.213371",
        volume_usd: { h24: "639027" },
      },
    },
  });
  assert.equal(token?.symbol, "QI");
  assert.equal(token?.normalizedSupply, 952605709.213371);

  const closes = parseOhlcvCloses({
    data: { attributes: { ohlcv_list: [[2, 0, 0, 0, 5, 1], [1, 0, 0, 0, 3, 1]] } },
  });
  assert.deepEqual(closes, [3, 5]);

  const holders = parseTopHolders(
    {
      data: {
        attributes: {
          holders: [{ address: "wallet1", label: "Wallet 1", amount: "310", percentage: "31.0", value: "100" }],
        },
      },
    },
    1_000,
  );
  assert.equal(holders[0].amountUi, 310);
  assert.equal(holders[0].usd, 100);
});

test("mint account and largest-account parsers", () => {
  const mint = parseChainAccount({
    data: {
      program: "spl-token-2022",
      parsed: {
        type: "mint",
        info: { decimals: 6, supply: "952605709213371", mintAuthority: null, freezeAuthority: null },
      },
    },
  });
  assert.equal(mint.kind, "mint");
  assert.equal(mint.mintAuthority, null);
  assert.ok(Math.abs((mint.supplyUi ?? 0) - 952605709.213371) < 1e-3);

  const largest = parseLargestAccounts([
    { address: "acct", amount: "1500000", decimals: 6, uiAmountString: "1.5" },
  ]);
  assert.equal(largest[0].amountUi, 1.5);
  assert.equal(uiFromRaw("952605709213371", 6), 952605709.213371);
});

test("the public RPC refusal is explained without pretending a retry will work", () => {
  const text = explainHolderRpcFailure("Too many requests for a specific RPC call");
  assert.match(text, /switched off|does not/i);
  assert.match(text, /SOLANA_RPC_URL/);
});

test("share text names the verdict and refuses advice", () => {
  const text = shareText(sample("Cracking"), "https://thin-ice.example/?mint=abc");
  assert.match(text, /CRACKING/);
  assert.match(text, /Not advice/);
  assert.doesNotMatch(text, /guaranteed|safe to buy|moon/i);
  assert.ok(text.length <= 280);
});

test("the card copy admits what it cannot see", () => {
  const joined = DOES_NOT_TELL_YOU.join(" ");
  assert.match(joined, /not financial advice/i);
  assert.match(joined, /Pump\.fun/);
  assert.match(joined, /snapshot/i);
});

test("usd formatting stays compact and small prices keep digits", () => {
  assert.equal(formatUsd(105_346), "$105k");
  assert.equal(formatUsd(0.000876), "$0.000876");
  assert.equal(formatPct(31, 0), "31%");
  assert.equal(hoursSince("2026-12-07T00:00:00Z", Date.parse("2026-12-07T03:00:00Z")), 3);
});

function fakePool(overrides: Partial<ParsedPool>): ParsedPool {
  return {
    address: "pool",
    name: "TOKEN / SOL",
    dex: null,
    reserveUsd: 1,
    volume24hUsd: 1,
    fdvUsd: null,
    marketCapUsd: null,
    createdAt: null,
    priceChange24hPct: null,
    baseMint: null,
    quoteMint: null,
    basePriceUsd: null,
    quotePriceUsd: null,
    baseSymbol: null,
    quoteSymbol: null,
    ...overrides,
  };
}

function sample(verdict: Analysis["score"]["verdict"]): Analysis {
  return {
    mint: MEME,
    redirectedFrom: null,
    token: {
      name: "Example",
      symbol: "EX",
      decimals: 6,
      imageUrl: null,
      priceUsd: 1,
      poolPriceUsd: 1,
      marketPriceUsd: 1,
      marketCapUsd: 1_000_000,
      fdvUsd: 1_000_000,
      coingeckoId: null,
      priceGapNote: null,
    },
    supply: { uiAmount: 1_000_000, source: "solana-rpc", coinGeckoAgrees: true },
    authorities: { read: true, mintAuthority: null, freezeAuthority: null, tokenProgram: "spl-token" },
    liquidity: {
      totalUsd: 8_200,
      poolCount: 1,
      quotedExit: true,
      volume24hUsd: 40_000,
      volumeToLiquidity: 4.8,
      primaryPool: null,
      sellImpact: { usd: 1000, priceImpactPct: 20, exceedsPool: false, note: "" },
      liquidityChangeNote: "",
      sparkline: [],
    },
    holders: {
      source: "unavailable",
      known: false,
      top10PctOfSupply: null,
      top10Usd: null,
      overhangRatio: 9,
      excludedPoolLikePct: null,
      rows: [],
      note: "",
      crossCheck: null,
    },
    score: {
      verdict,
      thickness: 20,
      confidence: "partial",
      headline: "",
      reasons: [],
      breakdown: [],
      holdersUnread: true,
    },
    doesNotTellYou: DOES_NOT_TELL_YOU,
    sources: [],
    fetchedAt: "2026-12-07T10:00:00.000Z",
    cached: false,
  };
}
