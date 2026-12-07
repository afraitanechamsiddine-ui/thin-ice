/**
 * Direct Solana JSON-RPC reads.
 *
 * getAccountInfo on the mint works on the public endpoint and gives supply,
 * decimals, mint authority, and freeze authority.
 *
 * getTokenLargestAccounts is how we see holder concentration on-chain. The
 * official public RPC has this method switched off (HTTP 429, "specific RPC
 * call", and waiting does not clear it). A provider URL in SOLANA_RPC_URL
 * is what turns it on. Token accounts from that call are not wallets; we
 * resolve the owner with getMultipleAccounts.
 */

import { isOfficialPublicRpc, solanaRpcHost, solanaRpcUrl } from "./config";
import { RpcUnavailable } from "./errors";
import { asRecord, num, str, uiFromRaw } from "./json";

export type ChainRead = {
  kind: "mint" | "token-account" | "other" | "unread";
  /** When kind is token-account, this is the mint it holds. */
  mint: string | null;
  decimals: number | null;
  supplyUi: number | null;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  tokenProgram: string | null;
  error: string | null;
};

export type LargestAccount = {
  address: string;
  amountUi: number;
  owner: string | null;
};

export type HolderRpcResult =
  | { ok: true; accounts: LargestAccount[]; host: string }
  | { ok: false; host: string; explanation: string };

const PERMANENT = /specific rpc call|secondary indexes|excluded from account|method not found|not available|invalid api key|api key/i;

export function explainHolderRpcFailure(message: string, host = solanaRpcHost()): string {
  const text = message.toLowerCase();
  if (text.includes("specific rpc call") || (text.includes("429") && isOfficialPublicRpc())) {
    return `The Solana host ${host} refused getTokenLargestAccounts. On the official public RPC that method is switched off — Solana documents the 429, and waiting does not help. Paste a Helius, Alchemy, or QuickNode URL into SOLANA_RPC_URL, or set a CoinGecko Analyst key with COINGECKO_PLAN=pro.`;
  }
  if (text.includes("secondary indexes") || text.includes("excluded from account") || text.includes("token-2022") || text.includes("tokenzqd")) {
    return `The RPC at ${host} does not index this token program, so it cannot list holders. Token-2022 mints (most Pump.fun coins) need a provider that indexes Token-2022. Helius serves getTokenLargestAccounts for those mints on its free plan.`;
  }
  if (text.includes("method not found") || text.includes("-32601")) {
    return `The RPC at ${host} does not implement getTokenLargestAccounts. Point SOLANA_RPC_URL at a provider that does, or use a CoinGecko Analyst key.`;
  }
  return `Solana at ${host} did not return holders (${message}). Liquidity is still measured. Overhang is not.`;
}

export async function readChainAccount(address: string): Promise<ChainRead> {
  try {
    const result = await rpc<{ value: unknown }>("getAccountInfo", [address, { encoding: "jsonParsed" }]);
    return parseChainAccount(result?.value);
  } catch (error) {
    const message = error instanceof Error ? error.message : "RPC failed";
    return {
      kind: "unread",
      mint: null,
      decimals: null,
      supplyUi: null,
      mintAuthority: null,
      freezeAuthority: null,
      tokenProgram: null,
      error: message,
    };
  }
}

export function parseChainAccount(value: unknown): ChainRead {
  const empty: ChainRead = {
    kind: "other",
    mint: null,
    decimals: null,
    supplyUi: null,
    mintAuthority: null,
    freezeAuthority: null,
    tokenProgram: null,
    error: null,
  };
  if (value == null) return empty;
  const record = asRecord(value);
  const data = asRecord(record?.data);
  const parsed = asRecord(data?.parsed);
  const info = asRecord(parsed?.info);
  const program = str(data?.program);
  const type = str(parsed?.type);
  if (!info || !type) return { ...empty, tokenProgram: program };
  if (type === "mint") {
    const decimals = num(info.decimals) ?? 0;
    const supplyRaw = str(info.supply);
    return {
      kind: "mint",
      mint: null,
      decimals,
      supplyUi: supplyRaw ? uiFromRaw(supplyRaw, decimals) : null,
      mintAuthority: str(info.mintAuthority),
      freezeAuthority: str(info.freezeAuthority),
      tokenProgram: program,
      error: null,
    };
  }
  if (type === "account") {
    return {
      kind: "token-account",
      mint: str(info.mint),
      decimals: num(asRecord(info.tokenAmount)?.decimals),
      supplyUi: null,
      mintAuthority: null,
      freezeAuthority: null,
      tokenProgram: program,
      error: null,
    };
  }
  return { ...empty, tokenProgram: program };
}

export async function readLargestHolders(mint: string): Promise<HolderRpcResult> {
  const host = solanaRpcHost();
  try {
    const result = await rpc<{ value: unknown }>("getTokenLargestAccounts", [mint, { commitment: "confirmed" }]);
    const rows = parseLargestAccounts(result?.value);
    const owners = await readOwners(rows.map((row) => row.address));
    return {
      ok: true,
      host,
      accounts: rows.map((row) => ({ ...row, owner: owners.get(row.address) ?? null })),
    };
  } catch (error) {
    if (error instanceof RpcUnavailable) {
      return { ok: false, host, explanation: error.explanation };
    }
    const message = error instanceof Error ? error.message : "RPC failed";
    return { ok: false, host, explanation: explainHolderRpcFailure(message, host) };
  }
}

export function parseLargestAccounts(value: unknown): Array<{ address: string; amountUi: number }> {
  if (!Array.isArray(value)) return [];
  const parsed: Array<{ address: string; amountUi: number }> = [];
  for (const entry of value) {
    const row = asRecord(entry);
    const address = str(row?.address);
    if (!address || !row) continue;
    const fromString = str(row.uiAmountString);
    const ui = fromString != null && Number.isFinite(Number(fromString))
      ? Number(fromString)
      : uiFromRaw(str(row.amount) ?? "", num(row.decimals) ?? 0);
    if (ui == null || !(ui > 0)) continue;
    parsed.push({ address, amountUi: ui });
  }
  return parsed;
}

async function readOwners(addresses: string[]): Promise<Map<string, string>> {
  const owners = new Map<string, string>();
  if (addresses.length === 0) return owners;
  try {
    const result = await rpc<{ value: unknown[] }>("getMultipleAccounts", [
      addresses,
      { encoding: "jsonParsed" },
    ]);
    const values = Array.isArray(result?.value) ? result.value : [];
    values.forEach((value, index) => {
      const owner = ownerFromParsedAccount(value);
      const address = addresses[index];
      if (owner && address) owners.set(address, owner);
    });
  } catch {
    // The balances still count. The card will show token-account addresses.
  }
  return owners;
}

export function ownerFromParsedAccount(value: unknown): string | null {
  const info = asRecord(asRecord(asRecord(asRecord(value)?.data)?.parsed)?.info);
  return str(info?.owner);
}

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const url = solanaRpcUrl();
  let lastMessage = "Solana RPC failed";
  const attempts = 3;
  for (let attempt = 0; attempt < attempts; attempt++) {
    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        cache: "no-store",
        signal: AbortSignal.timeout(12_000),
      });
    } catch (error) {
      lastMessage = error instanceof Error ? error.message : "network error";
      if (attempt < attempts - 1) await sleep(400 * (attempt + 1));
      continue;
    }
    const json = (await response.json().catch(() => null)) as {
      result?: T;
      error?: { message?: string; code?: number };
    } | null;
    const message = json?.error?.message || (response.status === 429 ? "429 Too many requests" : "");
    // The official public RPC answers getTokenLargestAccounts with a 429 that
    // never clears. Other 429s are ordinary rate limits and get a short retry.
    const switchedOff = /specific rpc call/i.test(message) || PERMANENT.test(message);
    if (message && switchedOff && method === "getTokenLargestAccounts") {
      throw new RpcUnavailable(explainHolderRpcFailure(message), message);
    }
    if (response.status === 429 && isOfficialPublicRpc(url) && method === "getTokenLargestAccounts") {
      throw new RpcUnavailable(explainHolderRpcFailure(message || "429"), message || "429");
    }
    if (response.status === 429 && attempt < attempts - 1) {
      lastMessage = message || "429";
      await sleep(700 * (attempt + 1));
      continue;
    }
    if (json?.error) {
      throw new Error(json.error.message || "RPC error");
    }
    if (!response.ok || !json) {
      lastMessage = `HTTP ${response.status}`;
      if (attempt < attempts - 1) {
        await sleep(400);
        continue;
      }
      throw new Error(lastMessage);
    }
    return json.result as T;
  }
  throw new Error(lastMessage);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
