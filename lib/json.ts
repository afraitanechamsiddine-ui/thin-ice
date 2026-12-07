/** Small helpers for reading JSON we do not control. */

export function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

export function num(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

/** Turn a raw integer token amount into a decimal UI amount without losing the whole part. */
export function uiFromRaw(raw: string, decimals: number): number | null {
  if (!/^\d+$/.test(raw)) return num(raw);
  const scale = BigInt(Math.max(0, Math.trunc(decimals)));
  const base = 10n ** scale;
  const value = BigInt(raw);
  const whole = value / base;
  const fraction = value % base;
  const fractionText =
    scale === 0n ? "" : fraction.toString().padStart(Number(scale), "0").slice(0, 8);
  const text = fractionText ? `${whole.toString()}.${fractionText}` : whole.toString();
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}
