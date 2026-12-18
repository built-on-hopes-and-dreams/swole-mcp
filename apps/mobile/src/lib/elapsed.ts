/** 0:07, 12:34, 1:02:03 */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** 0:07.042, 12:34.500, 1:02:03.009 (a stopped stopwatch). */
export function formatElapsedMs(ms: number): string {
  const v = Math.max(0, Math.floor(ms));
  return `${formatElapsed(v)}.${String(v % 1000).padStart(3, '0')}`;
}

/**
 * A finished length in words, for lists and headers where a clock-style "1:31" reads like a time of
 * day: "45 s", "18 min", "1 h", "1 h 31 min". Rounded down to the minute past one minute.
 */
export function formatLength(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  if (total < 60) return `${total} s`;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/**
 * The next moment after `now` on the grid `anchor + k × step`: when a clock counting from (or
 * down to) `anchor` in whole steps shows its next value. A stopwatch's grid is its start; a
 * countdown's is its end, since its seconds turn over at end − k s.
 */
export function nextTick(now: number, step: number, anchor: number): number {
  return anchor + (Math.floor((now - anchor) / step) + 1) * step;
}
