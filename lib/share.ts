import { formatMultiple, formatUsd } from "./format";
import type { Analysis } from "./types";

/** Text for the X intent link. Kept short enough to fit a post with the page URL. */
export function shareText(analysis: Analysis, pageUrl: string): string {
  const symbol = analysis.token.symbol && analysis.token.symbol !== "?" ? `$${analysis.token.symbol}` : "this coin";
  const verdict = analysis.score.verdict ? analysis.score.verdict.toUpperCase() : "NO VERDICT";
  const pools = analysis.liquidity.poolCount === 1 ? "1 pool" : `${analysis.liquidity.poolCount} pools`;
  const overhang =
    analysis.holders.overhangRatio != null
      ? `Top 10 hold ~${formatMultiple(analysis.holders.overhangRatio)} that liquidity`
      : "Top holders were not measured on this run";
  const lines = [
    `How thin is the ice under ${symbol}?`,
    `Verdict: ${verdict}`,
    `Liquidity: ${formatUsd(analysis.liquidity.totalUsd)} across ${pools}`,
    overhang,
    "Thin Ice · CoinGecko + Solana. Not advice.",
    pageUrl,
  ];
  let text = lines.join("\n");
  if (text.length > 280) text = lines.slice(0, -1).join("\n");
  return text;
}

export function xIntentUrl(text: string): string {
  return `https://x.com/intent/post?text=${encodeURIComponent(text)}`;
}
