/** Short-lived in-memory cache. One serverless instance does not share it with another. */

type Entry = { expires: number; value: unknown };

const store = new Map<string, Entry>();
const inflight = new Map<string, Promise<unknown>>();
const MAX_ENTRIES = 200;

export async function withCache<T>(
  key: string,
  ttlMs: number,
  load: () => Promise<T>,
  fresh = false,
): Promise<{ value: T; cached: boolean }> {
  if (!fresh) {
    const hit = store.get(key);
    if (hit && hit.expires > Date.now()) {
      return { value: hit.value as T, cached: true };
    }
    const pending = inflight.get(key);
    if (pending) return { value: (await pending) as T, cached: false };
  }

  const promise = load()
    .then((value) => {
      remember(key, value, ttlMs);
      return value;
    })
    .finally(() => {
      inflight.delete(key);
    });
  inflight.set(key, promise);
  const value = await promise;
  return { value, cached: false };
}

export function readCache<T>(key: string): T | null {
  const hit = store.get(key);
  if (!hit || hit.expires <= Date.now()) return null;
  return hit.value as T;
}

export function writeCache<T>(key: string, value: T, ttlMs: number): void {
  remember(key, value, ttlMs);
}

function remember(key: string, value: unknown, ttlMs: number): void {
  if (store.size >= MAX_ENTRIES) {
    const oldest = store.keys().next().value;
    if (oldest) store.delete(oldest);
  }
  store.set(key, { expires: Date.now() + ttlMs, value });
}
