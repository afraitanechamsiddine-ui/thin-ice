import { RateLimitError, UpstreamError } from "./errors";

export type FetchResult = {
  status: number;
  json: unknown;
  cached: boolean;
};

const OK_TTL_MS = 60_000;
const MISS_TTL_MS = 20_000;

type CacheEntry = { expires: number; status: number; json: unknown };
const responses = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<FetchResult>>();

/**
 * GET JSON with a short cache and one or two waits on HTTP 429.
 * `fresh` skips the cache read. Failures other than 404 are not cached.
 */
export async function getJson(
  url: string,
  headers: Record<string, string>,
  fresh = false,
): Promise<FetchResult> {
  if (!fresh) {
    const hit = responses.get(url);
    if (hit && hit.expires > Date.now()) {
      return { status: hit.status, json: hit.json, cached: true };
    }
    const pending = inflight.get(url);
    if (pending) return pending;
  }

  const promise = fetchWithRetry(url, headers).then((result) => {
    if (result.status === 200) remember(url, result, OK_TTL_MS);
    else if (result.status === 404) remember(url, result, MISS_TTL_MS);
    return result;
  });
  const tracked = promise.finally(() => inflight.delete(url));
  inflight.set(url, tracked);
  return tracked;
}

async function fetchWithRetry(url: string, headers: Record<string, string>): Promise<FetchResult> {
  let lastStatus = 0;
  let lastJson: unknown = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    let response: Response;
    try {
      response = await fetch(url, {
        headers: {
          accept: "application/json",
          "user-agent": "thin-ice/0.1 (educational; +https://www.coingecko.com)",
          ...headers,
        },
        cache: "no-store",
        signal: AbortSignal.timeout(12_000),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "network error";
      if (attempt < 2) {
        await sleep(400 * (attempt + 1));
        continue;
      }
      throw new UpstreamError(`The data source did not answer (${message}). Nothing was guessed.`);
    }

    const json = await readBody(response);
    lastStatus = response.status;
    lastJson = json;
    if (response.status === 429 && attempt < 2) {
      const hinted = Number(response.headers.get("retry-after"));
      const waitMs = Number.isFinite(hinted) && hinted > 0 ? Math.min(hinted, 8) * 1000 : 1200 * (attempt + 1);
      await sleep(waitMs);
      continue;
    }
    return { status: response.status, json, cached: false };
  }
  return { status: lastStatus, json: lastJson, cached: false };
}

export function rateLimitMessage(who: string): string {
  return `${who} is rate-limiting this app. Wait about a minute and read the coin again. Nothing was guessed.`;
}

export function throwIfBothRateLimited(primaryStatus: number, fallbackStatus: number, who: string): void {
  if (primaryStatus === 429 && fallbackStatus === 429) {
    throw new RateLimitError(rateLimitMessage(who));
  }
}

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { raw: text.slice(0, 180) };
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function remember(url: string, result: FetchResult, ttlMs: number): void {
  if (responses.size > 200) {
    const oldest = responses.keys().next().value;
    if (oldest) responses.delete(oldest);
  }
  responses.set(url, { expires: Date.now() + ttlMs, status: result.status, json: result.json });
}
