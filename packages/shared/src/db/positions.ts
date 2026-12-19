/**
 * Fractional positions for lists edited concurrently (build spec decision 8): a position is a string
 * of base-62 digits `[0-9A-Za-z]` compared byte by byte (`collate "C"`), ties broken by id. A new
 * item between two others gets a key between theirs, so offline inserts never collide and moving an
 * item rewrites only that item. Keys never end in '0', so there is always room between two keys.
 */
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const idx = (c: string) => DIGITS.indexOf(c);

function midpoint(a: string, b: string | null): string {
  if (b !== null && a >= b) throw new Error(`position ${a} is not before ${b}`);
  if (b !== null) {
    let n = 0;
    while ((a[n] ?? '0') === b[n]) n++;
    if (n > 0) return b.slice(0, n) + midpoint(a.slice(n), b.slice(n));
  }
  const da = a ? idx(a[0]!) : 0;
  const db = b !== null ? idx(b[0]!) : DIGITS.length;
  if (db - da > 1) return DIGITS[Math.round((da + db) / 2)]!;
  if (b !== null && b.length > 1) return b[0]!;
  return DIGITS[da]! + midpoint(a.slice(1), null);
}

/** A key strictly between `before` and `after` (null = the start or the end of the list). */
export const keyBetween = (before: string | null, after: string | null): string => midpoint(before ?? '', after);

/** `n` evenly spaced keys for a new list. */
export function freshKeys(n: number): string[] {
  let width = 1;
  while (DIGITS.length ** width <= n + 1) width++;
  const space = DIGITS.length ** width;
  const step = Math.floor(space / (n + 1));
  const out: string[] = [];
  for (let i = 1; i <= n; i++) {
    let v = step * i;
    let s = '';
    for (let w = 0; w < width; w++) {
      s = DIGITS[v % DIGITS.length]! + s;
      v = Math.floor(v / DIGITS.length);
    }
    out.push(s.replace(/0+$/, '') || DIGITS[1]!);
  }
  return out;
}

/**
 * Positions for a list in this order, keeping each item's previous position wherever the order
 * still allows it, so a saved list rewrites only the items that moved or are new.
 */
export function assignPositions(ids: readonly string[], prev: ReadonlyMap<string, string>): string[] {
  if (!ids.some((id) => prev.has(id))) return freshKeys(ids.length);
  const out: string[] = [];
  let last: string | null = null;
  for (let i = 0; i < ids.length; i++) {
    const p = prev.get(ids[i]!);
    if (p != null && (last === null || p > last)) {
      out.push(p);
      last = p;
      continue;
    }
    let upper: string | null = null;
    for (let j = i + 1; j < ids.length; j++) {
      const q = prev.get(ids[j]!);
      if (q != null && (last === null || q > last)) {
        upper = q;
        break;
      }
    }
    last = keyBetween(last, upper);
    out.push(last);
  }
  return out;
}

/** Sort rows the way every list reads: by position, ties by id. */
export const byPosition = <R extends { position: string; id: string }>(a: R, b: R) =>
  a.position < b.position ? -1 : a.position > b.position ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
