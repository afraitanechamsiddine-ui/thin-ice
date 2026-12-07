/** Display helpers. Compact on purpose so the card stays one screen on a phone. */

export function formatUsd(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const sign = value < 0 ? "-" : "";
  const absolute = Math.abs(value);
  if (absolute === 0) return "$0";
  if (absolute >= 1_000_000_000) return `${sign}$${trimNumber(absolute / 1e9)}B`;
  if (absolute >= 1_000_000) return `${sign}$${trimNumber(absolute / 1e6)}M`;
  if (absolute >= 10_000) return `${sign}$${trimNumber(absolute / 1e3)}k`;
  if (absolute >= 1_000) return `${sign}$${group(Math.round(absolute))}`;
  if (absolute >= 1) return `${sign}$${trimNumber(absolute)}`;
  const digits = Math.min(8, Math.max(2, Math.ceil(-Math.log10(absolute)) + 2));
  return `${sign}$${absolute.toFixed(digits)}`;
}

export function formatPct(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const absolute = Math.abs(value);
  const places = absolute >= 100 ? 0 : digits;
  const sign = value < 0 ? "-" : "";
  return `${sign}${absolute.toFixed(places)}%`;
}

export function formatSignedPct(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return "—";
  if (value > 0) return `+${formatPct(value, digits)}`;
  return formatPct(value, digits);
}

export function formatMultiple(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  if (value >= 100) return `${Math.round(value)}×`;
  if (value >= 10) return `${trimNumber(value, 1)}×`;
  return `${trimNumber(value, 2)}×`;
}

export function formatAge(hours: number | null | undefined): string {
  if (hours == null || !Number.isFinite(hours)) return "unknown age";
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))}m old`;
  if (hours < 48) return `${Math.round(hours)}h old`;
  const days = hours / 24;
  if (days < 60) return `${Math.round(days)}d old`;
  const months = days / 30.44;
  if (months < 24) return `${Math.round(months)}mo old`;
  return `${trimNumber(days / 365, 1)}y old`;
}

export function formatSupply(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  if (value >= 1_000_000_000) return `${trimNumber(value / 1e9)}B`;
  if (value >= 1_000_000) return `${trimNumber(value / 1e6)}M`;
  return group(Math.round(value));
}

export function shortAddress(address: string): string {
  if (address.length <= 12) return address;
  return `${address.slice(0, 4)}…${address.slice(-4)}`;
}

export function hoursSince(iso: string | null | undefined, now = Date.now()): number | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, (now - parsed) / 3_600_000);
}

function trimNumber(value: number, places?: number): string {
  const digits = places ?? (value >= 100 ? 0 : value >= 10 ? 1 : 2);
  return value
    .toFixed(digits)
    .replace(/\.0+$/, "")
    .replace(/(\.\d*[1-9])0+$/, "$1");
}

function group(value: number): string {
  return Math.round(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
