/**
 * The words on the card. Kept in one place so the PNG, the page, and the
 * tests cannot drift apart. We would rather sound cautious than exciting.
 */

export const DOES_NOT_TELL_YOU = [
  "This is not financial advice, and it is not a rug detector.",
  "Mint and freeze flags are facts from the mint account. On Pump.fun-style tokens they are usually already revoked, so a clean flag is not a thick-ice signal. The verdict does not treat “revoked” as a point in your favour.",
  "Liquidity is a snapshot. CoinGecko does not give a history of adds and pulls, so a thick reading can go thin in one transaction after you look.",
  "The top 10 misses anyone who split coins across many wallets, and it can include a market maker or a locker we failed to recognise.",
  "The $1,000 price impact is a constant-product sketch that assumes half the pool is the token. PumpSwap, Raydium CLMM, and bonding curves can move more than that.",
];

export const LIQUIDITY_CHANGE_NOTE =
  "Not measured. The pool endpoints report how much liquidity is there now, not whether it was pulled yesterday. Treat every reading as a snapshot.";
