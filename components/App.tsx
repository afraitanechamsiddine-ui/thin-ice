"use client";

import { useEffect, useRef, useState } from "react";
import { IceCard } from "./IceCard";
import { formatSignedPct, formatUsd } from "../lib/format";
import { shareText, xIntentUrl } from "../lib/share";
import type { Analysis, TrendingPool } from "../lib/types";

type ListName = "trending" | "new";

export function App() {
  const [draft, setDraft] = useState("");
  const [list, setList] = useState<ListName>("trending");
  const [picks, setPicks] = useState<TrendingPool[]>([]);
  const [pickSource, setPickSource] = useState("");
  const [pickError, setPickError] = useState("");
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const cardRef = useRef<HTMLElement>(null);
  const requestId = useRef(0);
  const started = useRef(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const mint = params.get("mint");
    if (mint && !started.current) {
      started.current = true;
      setDraft(mint);
      void run(mint, false);
    }
    // The mint in the URL is the only thing we want on first paint.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(`/api/trending?list=${list}`);
        const body = (await response.json()) as { pools?: TrendingPool[]; source?: string; error?: string };
        if (cancelled) return;
        if (!response.ok) {
          setPickError(body.error || "The pool list did not load.");
          setPicks([]);
          return;
        }
        setPickError("");
        setPicks(body.pools ?? []);
        setPickSource(body.source ?? "");
      } catch {
        if (!cancelled) setPickError("The pool list did not load. Paste a mint anyway.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [list]);

  async function run(raw: string, fresh: boolean) {
    const query = raw.trim();
    if (!query) {
      setError("Paste a Solana mint first.");
      return;
    }
    const id = ++requestId.current;
    setLoading(true);
    setError("");
    setCopied(false);
    try {
      const response = await fetch(`/api/analyze?mint=${encodeURIComponent(query)}${fresh ? "&fresh=1" : ""}`);
      const body = (await response.json()) as Analysis & { error?: string };
      if (id !== requestId.current) return;
      if (!response.ok || body.error) {
        setAnalysis(null);
        setError(body.error || "That read failed.");
        return;
      }
      setAnalysis(body);
      setDraft(body.mint);
      const url = new URL(window.location.href);
      url.searchParams.set("mint", body.mint);
      window.history.replaceState(null, "", url);
    } catch {
      if (id === requestId.current) setError("The browser could not reach the server.");
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }

  async function downloadPng() {
    const node = cardRef.current;
    if (!node || !analysis) return;
    const { toPng } = await import("html-to-image");
    const options = { cacheBust: true, pixelRatio: 2, backgroundColor: "#08141c" };
    let dataUrl: string;
    try {
      dataUrl = await toPng(node, options);
    } catch {
      dataUrl = await toPng(node, {
        ...options,
        filter: (domNode) => !(domNode instanceof HTMLImageElement),
      });
    }
    const link = document.createElement("a");
    const symbol = analysis.token.symbol.replace(/[^\w.-]+/g, "") || "token";
    link.download = `thin-ice-${symbol}.png`;
    link.href = dataUrl;
    link.click();
  }

  async function copyShare() {
    if (!analysis) return;
    const text = shareText(analysis, window.location.href);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
      setError("Clipboard was blocked. Use Share on X, which already has the text.");
    }
  }

  const shareHref = analysis ? xIntentUrl(shareText(analysis, typeof window === "undefined" ? "" : window.location.href)) : "#";

  return (
    <main className="page">
      <header>
        <p className="brand">
          <Mark />
          Thin Ice
        </p>
        <h1>How thin is the ice under this coin?</h1>
        <p className="lede">
          Paste a Solana mint, or pick a pool that is trending today. One card compares the liquidity you could
          actually sell into with the coins the biggest wallets are holding.
        </p>
      </header>

      <form
        className="search"
        onSubmit={(event) => {
          event.preventDefault();
          void run(draft, false);
        }}
      >
        <div>
          <label htmlFor="mint">Solana mint or pool</label>
          <input
            id="mint"
            name="mint"
            type="text"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="Mint address, or a Solscan link"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
        </div>
        <button type="submit" disabled={loading}>
          {loading ? "Reading…" : "Read the ice"}
        </button>
      </form>

      <section className="pools" aria-label="Solana pools">
        <div className="pools-head">
          <div className="tabs" role="tablist" aria-label="Which pools to show">
            <button type="button" role="tab" aria-selected={list === "trending"} onClick={() => setList("trending")}>
              Trending
            </button>
            <button type="button" role="tab" aria-selected={list === "new"} onClick={() => setList("new")}>
              New pools
            </button>
          </div>
          {pickSource ? <p className="source-line">{pickSource}</p> : null}
        </div>
        {pickError ? <p className="hint">{pickError}</p> : null}
        <div className="chips">
          {picks.map((pool) => (
            <button key={pool.poolAddress} type="button" className="chip" onClick={() => void run(pool.mint, false)}>
              <span className="chip-sym">{pool.symbol}</span>
              <span className="chip-meta">{formatUsd(pool.reserveUsd)} liquidity</span>
              <span className={pool.priceChange24hPct != null && pool.priceChange24hPct < 0 ? "chip-meta down" : "chip-meta up"}>
                {formatSignedPct(pool.priceChange24hPct)} 24h
              </span>
            </button>
          ))}
        </div>
      </section>

      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}

      <section className="result" aria-live="polite">
        {loading && !analysis ? <p className="status">Reading pools, the mint account, and holders…</p> : null}
        {analysis ? (
          <>
            <div className="result-head">
              <p className="source-line">{analysis.sources.map((source) => `${source.name}: ${source.ok ? "ok" : "gap"}`).join(" · ")}</p>
              <button type="button" className="ghost" onClick={() => void run(analysis.mint, true)} disabled={loading}>
                {loading ? "Reading…" : "Read again"}
              </button>
            </div>
            <IceCard analysis={analysis} ref={cardRef} />
            <div className="actions">
              <button type="button" onClick={() => void downloadPng()}>
                Download PNG
              </button>
              <a className="link-button" href={shareHref} target="_blank" rel="noreferrer">
                Share on X
              </a>
              <button type="button" className="ghost" onClick={() => void copyShare()}>
                {copied ? "Copied" : "Copy text"}
              </button>
            </div>
          </>
        ) : (
          !loading && (
            <div className="ghost-card">
              <p>The card lands here. It will show three things and nothing invented:</p>
              <ol>
                <li>Exit liquidity — pool size, age, how many pools, volume versus that size.</li>
                <li>Holder overhang — what the top 10 could dump, once a holder source actually answers.</li>
                <li>A verdict — Thick, Thin, or Cracking — plus what this does not tell you.</li>
              </ol>
            </div>
          )
        )}
      </section>

      <footer className="page-foot">
        Thin Ice is one reading of public market data and the mint account. It is not financial advice. The CoinGecko
        key and the RPC URL stay on the server.
      </footer>
    </main>
  );
}

function Mark() {
  return (
    <svg width="18" height="18" viewBox="0 0 32 32" aria-hidden="true">
      <path d="M16 4 27 23 16 28 5 23Z" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M16 9v15M11 21l11-2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}
