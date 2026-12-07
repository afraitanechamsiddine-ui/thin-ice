# Demo script

Aim for under three minutes. Record the phone-sized window or a narrow browser, because the card is the shot. Speak the lines; the brackets are what you click.

Have `npm run dev` already open on the home page before you hit record. No key is required for this cut. If you have added an Analyst key or a Helius URL, use the alternate line in the overhang beat.

## 0:00 – 0:20 · The question

Show the empty page. Do not scroll yet.

> This is Thin Ice. One question: how thin is the ice under this Solana coin? You paste a mint, or you tap a pool that is trending today, and you get a single card. Not a dashboard.

## 0:20 – 0:45 · A live pool

Point at the trending chips.

> These are Solana pools from CoinGecko's on-chain data — GeckoTerminal when there is no key. Liquidity and the 24-hour move are on the chip. I'll open one.

[Tap a chip that is not a giant, well-known coin. A smaller pool makes the card more interesting. If the chips failed to load, paste a mint instead and say the list was rate-limited.]

> It is reading the pools, the mint account on Solana, and holders.

## 0:45 – 1:25 · Exit liquidity

When the card lands, stay on the left column. Trace with the cursor: liquidity, deepest pool, age, volume versus liquidity, the $1,000 line.

> Exit liquidity is the dollars you could actually sell into. This one has [read the number] across [N] pools. The deepest pool is [age]. Volume over the last day is [X] times that liquidity. A one-thousand-dollar sell, on a simple constant-product sketch, moves the price about [read the percent]. That sketch assumes half the pool is the token. Real slippage can be worse. And this line is deliberate: liquidity *change* is not measured. We see the size right now, not whether someone pulled it an hour ago.

## 1:25 – 1:55 · Overhang, including the honest gap

Move to the right column.

**If holders were not read** (the default public RPC):

> Holder overhang is the other half, and this run does not have it. The public Solana endpoint can read the mint — supply, mint authority, freeze authority — but it does not serve the holder list. Solana documents that call as switched off. The card says so, and it refuses to call the ice Thick. "We could not see the whales" is not the same as "the whales are small."

**If you configured an Analyst key or a private RPC:**

> The top 10, with pool vaults set aside, hold [percent] of supply, about [dollars]. That is [N] times the liquidity under them. If both CoinGecko and the chain answered, the card says whether they agree.

## 1:55 – 2:20 · The verdict

Go back to the big word and the score rows under it.

> The verdict is [Thick, Thin, or Cracking]. Thickness is [N] out of 100. The rows are the whole formula: pool size, overhang, trading versus depth, and how old the pool is. An active mint authority would subtract points. A revoked one does not add any. On Pump.fun tokens that flag is usually already clean, so we do not treat it as safety.

## 2:20 – 2:40 · What it does not tell you

Scroll to the note at the bottom of the card. Read the first two lines, not all five.

> Not financial advice, and not a rug detector. It does not see wallets that split their coins, and it does not see liquidity that moves after you look.

## 2:40 – 3:00 · Share it

[Click Download PNG. Let the file appear. Then hover Share on X. Do not post unless you mean to.]

> The card downloads as a PNG, and this opens an X post with the verdict, the liquidity, and a "not advice" line. That is the whole product: one card you can hand to someone else.

Stop. If you still have ten seconds, flash `/api/health` and say the key never reaches the browser.
