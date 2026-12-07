/**
 * Pull a Solana address out of whatever the user pasted: a mint, a pool
 * address, or a Solscan / GeckoTerminal / Dexscreener link.
 * Base58, no 0/O/I/l, 32 to 44 characters (a 32-byte public key).
 */

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function isSolanaAddress(value: string): boolean {
  return BASE58.test(value);
}

export function normalizeAddress(raw: string): string | null {
  let text = raw.trim();
  if (!text) return null;
  if (/^solana_/i.test(text)) text = text.slice("solana_".length);
  if (isSolanaAddress(text)) return text;
  const found = text.match(/[1-9A-HJ-NP-Za-km-z]{32,44}/);
  return found ? found[0] : null;
}
