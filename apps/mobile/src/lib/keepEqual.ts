/**
 * `next` with every part that equals the same part of `prev` replaced by prev's object, so a
 * document read again from its rows keeps the identity of whatever didn't change: memoised rows and
 * cards (ADR 0046) re-render only for what moved. Plain data only (objects, arrays, primitives).
 */
export function keepEqual<T>(prev: T, next: T): T {
  if (Object.is(prev, next)) return prev;
  if (typeof prev !== 'object' || typeof next !== 'object' || prev === null || next === null) return next;
  if (Array.isArray(prev) !== Array.isArray(next)) return next;
  if (Array.isArray(prev) && Array.isArray(next)) {
    // Items of a list are matched by id when they have one (a set moved or removed keeps the others).
    const byId = new Map<unknown, unknown>();
    for (const x of prev) if (x && typeof x === 'object' && 'id' in x) byId.set((x as { id: unknown }).id, x);
    let same = prev.length === next.length;
    const out = next.map((x, i) => {
      const p = x && typeof x === 'object' && 'id' in x && byId.has((x as { id: unknown }).id) ? byId.get((x as { id: unknown }).id) : prev[i];
      const kept = keepEqual(p, x);
      if (kept !== prev[i]) same = false;
      return kept;
    });
    return (same ? prev : out) as T;
  }
  const p = prev as Record<string, unknown>;
  const n = next as Record<string, unknown>;
  const keys = Object.keys(n);
  let same = keys.length === Object.keys(p).length;
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    out[k] = keepEqual(p[k], n[k]);
    if (out[k] !== p[k] || !(k in p)) same = false;
  }
  return (same ? prev : out) as T;
}
