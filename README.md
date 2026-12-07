# Thin Ice

Paste a Solana meme coin and see if its exit liquidity can survive its top holders. Built with CoinGecko data.

How thin is the ice under this Solana coin?

You paste a token mint, or tap one of today's trending Solana pools. The app gives you **one card**. The card compares two things:

- **Exit liquidity** — dollars actually sitting in pools, how many pools, how old the deepest one is, 24h volume versus that liquidity, and a plain sketch of what a $1,000 sell would do to the price.
- **Holder overhang** — how much the top 10 holders (after setting aside accounts that look like the pool itself) could sell, compared with that liquidity.

The verdict is **Thick**, **Thin**, or **Cracking**. If the biggest wallets were not read, the card will not say Thick. It also says, on the card, what this does **not** tell you. It is not financial advice and it is not a rug detector.

The card is the product. You can download it as a PNG or open an X share link with a short text.

## Screenshots

![Search, with a mint box and trending Solana pools](docs/screenshots/search.png)

![A finished card: verdict, liquidity, overhang, and the honesty note](docs/screenshots/card.png)

![The same card on a phone-width screen](docs/screenshots/mobile.png)

## Setup

You need Node.js 20 or newer.

```bash
cd thin-ice
cp .env.example .env.local
npm install
npm test
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Paste a Solana mint, or tap a trending pool.

`.env.local` is gitignored. The example file is safe to commit because the key lines are empty.

```bash
# demo → api.coingecko.com, header x-cg-demo-api-key
# pro  → pro-api.coingecko.com, header x-cg-pro-api-key
# An Analyst, Lite, Pro, or Enterprise key uses pro.
COINGECKO_PLAN=demo
COINGECKO_API_KEY=

# Official public RPC. It can read the mint. It cannot list holders.
SOLANA_RPC_URL=https://api.mainnet-beta.solana.com
```

Leave the key empty and the app still runs. See below for what stays off.

Check the switches any time at [http://localhost:3000/api/health](http://localhost:3000/api/health). That route reports the plan and the RPC hostname. It never prints the key.

## How CoinGecko API is used

All CoinGecko calls happen in server routes (`app/api/analyze`, `app/api/trending`). The browser never receives `COINGECKO_API_KEY`.

| What the card needs | Endpoint | When |
| --- | --- | --- |
| Trending and new Solana pools | `GET /onchain/networks/solana/trending_pools` and `.../new_pools` | The chips under the search box |
| Token name, price, supply, image | `GET /onchain/networks/solana/tokens/{mint}` | Every read |
| Pools: liquidity, age, volume, 24h price change | `GET /onchain/networks/solana/tokens/{mint}/pools` | Every read |
| Hourly candles for the sparkline | `GET /onchain/networks/solana/pools/{pool}/ohlcv/hour` | After the deepest pool is known |
| Top holders (labels, balances, USD) | `GET /onchain/networks/solana/tokens/{mint}/top_holders?holders=40` | Only when `COINGECKO_PLAN=pro` and a key is set. Analyst plan and above. |
| Market price cross-check | `GET /simple/token_price/solana?contract_addresses={mint}` | Every read. This one also works with no key. |

With a key, the app calls `pro-api.coingecko.com` or `api.coingecko.com` first, using `x-cg-pro-api-key` or `x-cg-demo-api-key`. If that host answers 401, 403, 429, or a server error, pool and token calls fall back to the public GeckoTerminal API (`api.geckoterminal.com/api/v2`), which uses the same JSON shape. Top holders are **not** on the public API. A 404 is checked there too, so a missing mint is a real miss rather than a plan limit.

Responses are cached in memory for about a minute. HTTP 429 is retried with `Retry-After` (or a short wait) and then, for pools, the public fallback. If both are rate-limiting, the page says so and does not invent numbers.

CoinGecko's token-level reserve and the sum of pools sometimes disagree. The card sums the pools you can see, and it says when the market price and the pool price are more than 5% apart. Exit math uses the pool price, because that is what a sell hits.

Only pools against SOL or a stablecoin count as exit liquidity. A QI/QCAT pair pays you in another meme, so it is left out. If a mint has no SOL or stable pool at all, the card says so and falls back to the pairs that do exist.

**Liquidity changes over time are not measured.** The pool endpoints report the size right now. The card says that, instead of drawing a fake "liquidity up 12%" line.

## How Solana is used

`SOLANA_RPC_URL` defaults to `https://api.mainnet-beta.solana.com`. The URL stays on the server. The page only shows the hostname, because these URLs often hide an API key in the path.

For every mint the app calls:

1. **`getAccountInfo`** with `jsonParsed` on the mint. That is the supply, decimals, mint authority, freeze authority, and whether the program is Token or Token-2022. Supply is cross-checked against CoinGecko's normalized supply. If they differ by more than 2%, the card uses the chain and says so.
2. **`getTokenLargestAccounts`** for the 20 largest token accounts. Those addresses are token accounts, not wallets, so the app follows them with **`getMultipleAccounts`** and reads the owner. Balances that look like a pool vault (a CoinGecko label, or a USD size within 12% of a pool reserve, and only among the two largest accounts) are set aside before the top 10 is summed.

The official public RPC **serves `getAccountInfo` and refuses `getTokenLargestAccounts`**. Solana's own docs say that method is turned off there: the answer is HTTP 429, "Too many requests for a specific RPC call", and waiting does not clear it. Many free public RPCs also skip the Token-2022 index, which is the program most Pump.fun coins use. The card says this in plain language and does not pretend the top 10 is zero.

To turn chain-side holders on, paste a provider URL that still serves the method. A free Helius RPC does, including Token-2022:

```bash
SOLANA_RPC_URL=https://mainnet.helius-rpc.com/?api-key=YOUR_KEY
```

If both CoinGecko top holders and the chain list come back, the card compares the filtered top-10 percentages. Agreement within 8 points is noted. A wider gap keeps the CoinGecko figure for the verdict, marks the read as partial, and shows both numbers.

Mint authority still set subtracts 8 from the 0–100 score. Freeze authority still set subtracts 4. **Revoked adds nothing.** A clean flag is the usual state of a launchpad token and is not a thick-ice signal.

If you paste a pool address, or a token account instead of the mint, the app follows it to the mint and says so on the card.

## The score, in one page

`lib/score.ts` is the whole formula. `npm test` locks the bands.

| Row | Points | What moves it |
| --- | --- | --- |
| Exit liquidity | 0–30 | Log scale from $1,000 (0) to $10,000,000 (30) |
| Holder overhang | 0–30 | Top-10 dollars ÷ pool liquidity. 0.25× is full marks, 20× is zero. Left out if holders were not read. |
| Trading vs depth | 0–15 | 24h volume ÷ liquidity. Around 0.15×–2× scores highest. Dead pools and violent churn score lower. |
| Age and routes | 0–15 | Age of the deepest pool, plus a small bump for a second and third pool. |

Those points are turned into 0–100. Then the authority penalties apply.

- **68–100 Thick**
- **40–67 Thin**
- **0–39 Cracking**

Unread holders cap the score at 67. No pool above $50 means no verdict at all.

The $1,000 impact is a constant-product sketch: half the deepest pool is treated as the token, and impact is `sell / (tokenSide + sell)`. The card says it is a sketch.

## What works with no key

- Trending and new Solana pools, token data, pool liquidity, volume, age, and the hourly sparkline, via the public GeckoTerminal API.
- A CoinGecko market-price cross-check via `simple/token_price`.
- The mint account from the public Solana RPC: supply, decimals, mint authority, freeze authority.
- The verdict from liquidity, age, and volume. It will not say Thick, because overhang was not measured.
- The PNG download and the X share link.

## What an Analyst key or a private RPC turns on

- **`COINGECKO_PLAN=pro` and `COINGECKO_API_KEY`**: on-chain calls use the pro host, and top holders (beta, up to 40 on Solana) fill the overhang column. The chain list cross-checks them when the RPC allows it.
- **`SOLANA_RPC_URL` pointing at Helius, Alchemy, or QuickNode**: `getTokenLargestAccounts` fills overhang even before the Analyst key arrives. This is the path that works for Token-2022 mints.

Nothing else is stubbed. There is no fake holder list and no fake liquidity history.

## Tests

```bash
npm test
```

`lib/sanity.test.ts` checks the verdict bands, the "cannot say Thick without holders" rule, the mint-authority penalty, the $1,000 impact sketch, pool-vault exclusion, address parsing, and a couple of real API payload shapes.

## Deploying to Vercel

The app is a normal Next.js server app. API routes are required, so do not turn on static export.

1. Push this repo and import it on Vercel.
2. Set `COINGECKO_PLAN`, `COINGECKO_API_KEY`, and `SOLANA_RPC_URL` in the project environment. Same names as `.env.local`.
3. Deploy. The free tier is enough. The analyze route stays under a short timeout because the calls run in parallel and responses are cached.

The public Solana RPC will rate-limit a deployed app faster than your laptop. Put a free provider URL in `SOLANA_RPC_URL` before you send people the link.

## Project layout

```
app/                pages and the three API routes
components/         the page and the card
lib/score.ts        the verdict
lib/holders.ts      pool vaults versus wallets
lib/coingecko.ts    key, plan, GeckoTerminal fallback
lib/solana.ts       mint account and largest holders
lib/analyze.ts      one read, assembled for the card
lib/sanity.test.ts  the tests
```
