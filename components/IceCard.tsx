"use client";

import { forwardRef } from "react";
import {
  formatAge,
  formatMultiple,
  formatPct,
  formatSignedPct,
  formatSupply,
  formatUsd,
  shortAddress,
} from "../lib/format";
import type { Analysis } from "../lib/types";

export const IceCard = forwardRef<HTMLElement, { analysis: Analysis }>(function IceCard({ analysis }, ref) {
  const verdict = analysis.score.verdict;
  const tone = verdict ? verdict.toLowerCase() : "none";
  const thickness = analysis.score.thickness;

  return (
    <article className="card" ref={ref} id="ice-card">
      <header className="card-top">
        <p className="card-kicker">Thin Ice</p>
        <p className="card-kicker">Solana</p>
      </header>

      <div className="token-row">
        {analysis.token.imageUrl ? (
          // The logo is decorative next to the name. Cross-origin so a PNG export can try to embed it.
          <img className="logo" alt="" src={analysis.token.imageUrl} />
        ) : (
          <div className="logo-fallback" aria-hidden="true">
            {(analysis.token.symbol || "?").slice(0, 1)}
          </div>
        )}
        <div className="token-copy">
          <h2>{analysis.token.symbol}</h2>
          <p>{analysis.token.name}</p>
        </div>
        <div className="price">{formatUsd(analysis.token.priceUsd)}</div>
      </div>

      {analysis.redirectedFrom ? (
        <p className="redirect">You pasted {shortAddress(analysis.redirectedFrom)}. This card is the token it points at.</p>
      ) : null}
      {analysis.token.priceGapNote ? <p className="gap-note">{analysis.token.priceGapNote}</p> : null}

      <p className={`verdict verdict-${tone}`}>{verdict ?? "No reading"}</p>
      <div className="meter" aria-hidden="true">
        <div
          className={`meter-fill fill-${tone}`}
          style={{ width: `${thickness == null ? 0 : thickness}%` }}
        />
      </div>
      <p className="meter-label">
        <span>{thickness == null ? "Thickness not scored" : `Thickness ${thickness} / 100`}</span>
        <span>{analysis.score.confidence === "full" ? "Full read" : "Partial read"}</span>
      </p>
      <p className="headline">{analysis.score.headline}</p>

      <div className="cols">
        <section className="section">
          <h3>Exit liquidity</h3>
          <dl>
            <div className="row">
              <dt>In tracked pools</dt>
              <dd>
                {formatUsd(analysis.liquidity.totalUsd)} · {analysis.liquidity.poolCount}{" "}
                {analysis.liquidity.poolCount === 1 ? "pool" : "pools"}
              </dd>
              <p className="row-detail">
                {analysis.liquidity.quotedExit
                  ? "SOL and stablecoin pools only. Pairs with other coins are not an exit."
                  : "No SOL or stablecoin pool. These pairs pay you in another token, not in SOL."}
              </p>
            </div>
            {analysis.liquidity.primaryPool ? (
              <div className="row">
                <dt>Deepest pool</dt>
                <dd>
                  {analysis.liquidity.primaryPool.name}
                  {analysis.liquidity.primaryPool.dex ? ` · ${analysis.liquidity.primaryPool.dex}` : ""}
                </dd>
                <p className="row-detail">
                  {formatUsd(analysis.liquidity.primaryPool.reserveUsd)} · {formatAge(analysis.liquidity.primaryPool.ageHours)}
                  {analysis.liquidity.primaryPool.priceChange24hPct != null
                    ? ` · pool price ${formatSignedPct(analysis.liquidity.primaryPool.priceChange24hPct)} in 24h`
                    : ""}
                </p>
              </div>
            ) : null}
            <div className="row">
              <dt>Volume versus liquidity</dt>
              <dd>
                {formatUsd(analysis.liquidity.volume24hUsd)} in 24h
                {analysis.liquidity.volumeToLiquidity != null
                  ? ` · ${formatMultiple(analysis.liquidity.volumeToLiquidity)} the pools`
                  : ""}
              </dd>
            </div>
            <div className="row">
              <dt>$1,000 sell</dt>
              <dd>{analysis.liquidity.sellImpact.note}</dd>
            </div>
            <div className="row">
              <dt>Liquidity change</dt>
              <dd>{analysis.liquidity.liquidityChangeNote}</dd>
            </div>
          </dl>
          <Sparkline closes={analysis.liquidity.sparkline} change={analysis.liquidity.primaryPool?.priceChange24hPct ?? null} />
        </section>

        <section className="section">
          <h3>Holder overhang</h3>
          <dl>
            <div className="row">
              <dt>Top 10, excluding pool-like accounts</dt>
              <dd>
                {analysis.holders.known
                  ? `${formatPct(analysis.holders.top10PctOfSupply, 1)} of supply · ${formatUsd(analysis.holders.top10Usd)}`
                  : "Not measured"}
              </dd>
            </div>
            <div className="row">
              <dt>Versus the pools</dt>
              <dd>
                {analysis.holders.overhangRatio != null
                  ? `${formatMultiple(analysis.holders.overhangRatio)} the liquidity`
                  : "Not scored"}
              </dd>
            </div>
            {analysis.holders.excludedPoolLikePct != null ? (
              <div className="row">
                <dt>Set aside as the pool</dt>
                <dd>{formatPct(analysis.holders.excludedPoolLikePct, 1)} of supply</dd>
              </div>
            ) : null}
          </dl>
          {analysis.holders.rows.length > 0 ? (
            <ul className="holders">
              {analysis.holders.rows.map((row) => (
                <li key={`${row.address}-${row.poolLike}`} className={row.poolLike ? "pool-like" : undefined}>
                  <span>
                    {shortAddress(row.address)}
                    {row.label ? ` · ${row.label}` : ""}
                    {row.poolLike ? " · pool-like" : ""}
                  </span>
                  <span>{formatPct(row.pct, 1)}</span>
                </li>
              ))}
            </ul>
          ) : null}
          <p className="row-detail">{analysis.holders.note}</p>
          {analysis.holders.crossCheck ? <p className="row-detail">{analysis.holders.crossCheck}</p> : null}
        </section>
      </div>

      {analysis.score.breakdown.length > 0 ? (
        <ul className="breakdown">
          {analysis.score.breakdown.map((row) => (
            <li key={row.id}>
              <span>{row.label}</span>
              <span className="points">{row.max > 0 ? `${row.points}/${row.max}` : row.points === 0 ? "—" : row.points}</span>
              <span className="detail">{row.detail}</span>
            </li>
          ))}
        </ul>
      ) : null}

      <p className="authority">{authorityCopy(analysis)}</p>
      <p className="authority">{supplyCopy(analysis)}</p>

      <section className="not">
        <h3>What this does not tell you</h3>
        <ul>
          {analysis.doesNotTellYou.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>

      <footer className="card-foot">
        <span>{analysis.sources.map((source) => source.name).join(" · ")}</span>
        <span>{new Date(analysis.fetchedAt).toISOString().slice(11, 16)} UTC{analysis.cached ? " · cached" : ""}</span>
      </footer>
    </article>
  );
});

function Sparkline({ closes, change }: { closes: number[]; change: number | null }) {
  if (closes.length < 2) return null;
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const span = max - min || 1;
  const width = 400;
  const height = 46;
  const points = closes
    .map((close, index) => {
      const x = (index / (closes.length - 1)) * width;
      const y = height - ((close - min) / span) * (height - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <div>
      <svg className="spark" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Hourly pool price over the last day">
        <polyline fill="none" stroke="#d8f6ff" strokeWidth="2" points={points} />
      </svg>
      <p className="spark-caption">
        Hourly closes on the deepest pool
        {change != null ? ` · ${formatSignedPct(change)} over 24h` : ""}
      </p>
    </div>
  );
}

function authorityCopy(analysis: Analysis): string {
  if (!analysis.authorities.read) {
    return "Mint and freeze authority were not read from the chain, so they were not scored.";
  }
  const mint = analysis.authorities.mintAuthority
    ? "Mint authority is still set, so more coins can be created."
    : "Mint authority is revoked.";
  const freeze = analysis.authorities.freezeAuthority
    ? "Freeze authority is still set."
    : "Freeze authority is revoked.";
  const program = analysis.authorities.tokenProgram === "spl-token-2022" ? " Token-2022 mint." : "";
  return `${mint} ${freeze}${program} A revoked flag is normal on launchpad tokens and is not a point for Thick.`;
}

function supplyCopy(analysis: Analysis): string {
  if (analysis.supply.uiAmount == null) return "Supply was not available.";
  const amount = formatSupply(analysis.supply.uiAmount);
  if (analysis.supply.source === "solana-rpc") {
    if (analysis.supply.coinGeckoAgrees == null) return `Supply ${amount} from the mint account.`;
    return analysis.supply.coinGeckoAgrees
      ? `Supply ${amount} on the mint account. CoinGecko matches.`
      : `Supply ${amount} on the mint account. CoinGecko's supply differs, so the card uses the chain.`;
  }
  return `Supply ${amount} from CoinGecko. The mint account was not read.`;
}
