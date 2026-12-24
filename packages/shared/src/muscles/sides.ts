/**
 * Work on each side of the body (ADR 0068). A set done on one side trains that side alone, so every
 * muscle holds what its left and its right did. Screens show one figure, both sides together, and name
 * a side only where they came out uneven.
 */
export interface SideWork {
  left: number;
  right: number;
}

export const NO_WORK: SideWork = { left: 0, right: 0 };
export const totalWork = (w: SideWork) => w.left + w.right;
export const evenWork = (total: number): SideWork => ({ left: total / 2, right: total / 2 });
export const addWork = (a: SideWork | undefined, b: SideWork): SideWork => (a ? { left: a.left + b.left, right: a.right + b.right } : b);

/** A side is named from this much more work than the other: less is rounding, or a rep. */
const UNEVEN_FROM = 0.05;

/** The side that did more, and by how much of the other side's work (null: the other did none). Null when they are even. */
export function unevenSide({ left, right }: SideWork): { side: 'left' | 'right'; more: number | null } | null {
  const [side, most, least] = left >= right ? (['left', left, right] as const) : (['right', right, left] as const);
  if (!(most > 0)) return null;
  if (!(least > 0)) return { side, more: null };
  const more = most / least - 1;
  return more >= UNEVEN_FROM ? { side, more } : null;
}

/** Worth a line without asking from this much more work on one side. */
const TELL_FROM = 0.1;

/** The muscle whose sides differ by the most work, and how many others are uneven too; null when all are close to even. */
export function mostUneven<K>(work: Iterable<readonly [K, SideWork]>): { muscle: K; sides: SideWork; others: number } | null {
  const uneven = [...work]
    .filter(([, w]) => {
      const u = unevenSide(w);
      return u !== null && (u.more === null || u.more >= TELL_FROM);
    })
    .sort(([, a], [, b]) => Math.abs(b.left - b.right) - Math.abs(a.left - a.right));
  const first = uneven[0];
  return first ? { muscle: first[0], sides: first[1], others: uneven.length - 1 } : null;
}

/** "Left +20%", "Right only"; null when the sides are even, which needs no words. */
export function sideText(w: SideWork): string | null {
  const u = unevenSide(w);
  if (!u) return null;
  const side = u.side === 'left' ? 'Left' : 'Right';
  // From twice the work on, a multiple says it better than a percentage.
  return u.more === null ? `${side} only` : u.more >= 1 ? `${side} ×${(u.more + 1).toFixed(1).replace(/\.0$/, '')}` : `${side} +${Math.round(u.more * 100)}%`;
}
