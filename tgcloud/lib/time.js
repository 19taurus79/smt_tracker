/**
 * Normalizes unix timestamps (seconds, milliseconds, Date, or ISO string) into unix milliseconds.
 */
export function toMs(ts, fallbackMs = Date.now()) {
  if (ts === null || ts === undefined || ts === '') return fallbackMs;
  if (ts instanceof Date) {
    const t = ts.getTime();
    return Number.isFinite(t) ? t : fallbackMs;
  }
  if (typeof ts === 'string') {
    const trimmed = ts.trim();
    if (!trimmed) return fallbackMs;
    const asNum = Number(trimmed);
    if (Number.isFinite(asNum)) {
      return asNum > 0 && asNum < 10_000_000_000 ? Math.round(asNum * 1000) : Math.round(asNum);
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? parsed : fallbackMs;
  }
  const num = Number(ts);
  if (!Number.isFinite(num) || num <= 0) return fallbackMs;
  return num < 10_000_000_000 ? Math.round(num * 1000) : Math.round(num);
}

export function formatIso(ts, fallbackMs = Date.now()) {
  return new Date(toMs(ts, fallbackMs)).toISOString();
}
