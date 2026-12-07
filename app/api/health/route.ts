import { coinGeckoConfig, solanaRpcHost } from "../../../lib/config";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Says which switches are on. Never returns the key or the full RPC URL. */
export async function GET(): Promise<Response> {
  const coinGecko = coinGeckoConfig();
  return Response.json({
    ok: true,
    coinGeckoPlan: coinGecko.plan,
    coinGeckoKeySet: coinGecko.hasKey,
    onchain: coinGecko.hasKey
      ? `CoinGecko ${coinGecko.plan} host, with GeckoTerminal as fallback`
      : "Public GeckoTerminal API (no CoinGecko key set)",
    market: "CoinGecko simple/token_price/solana",
    solanaRpcHost: solanaRpcHost(),
    holders: coinGecko.hasKey && coinGecko.plan === "pro"
      ? "CoinGecko top_holders, cross-checked with Solana getTokenLargestAccounts"
      : "Solana getTokenLargestAccounts when the RPC serves it. The official public RPC does not. CoinGecko top_holders needs COINGECKO_PLAN=pro.",
  });
}
