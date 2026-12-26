import { leavesOfShareSlug, muscleSlugLabel, topLevelGroupIdOf, type MuscleAllocation, type MuscleShareSlug } from '@swole/shared';

/**
 * How an exercise's work splits over its muscles, as the form edits it: a row per muscle (or whole group) with a
 * percentage. What was typed holds; the rest of the 100% goes to the other rows, in the proportions they had. So the
 * rows make 100% by themselves, and only typing more than there is leaves something to settle (`effortProblem`).
 */
export interface EffortRow {
  slug: MuscleShareSlug;
  /** Its part of the work beside the other rows' (any scale). */
  weight: number;
  /** The percentage typed for it, else null. */
  typed: number | null;
  /** When it was typed, among the typed ones: the longest ago gives way first. */
  turn: number;
  /** A group standing for several muscles with shares of their own (copied from the library): they keep their proportions. */
  parts?: { slug: MuscleShareSlug; weight: number }[];
}

/** More muscles than this show as their groups. */
const MOST_ROWS = 5;

const sum = (ns: readonly number[]) => ns.reduce((a, b) => a + b, 0);

/** An exercise's stored shares as rows, the biggest first. */
export function effortOf(muscles: MuscleAllocation): EffortRow[] {
  const row = (slug: MuscleShareSlug, weight: number): EffortRow => ({ slug, weight, typed: null, turn: 0 });
  let rows = muscles.map((m) => row(m.slug, m.share));
  if (rows.length > MOST_ROWS) {
    const groups = new Map<string, EffortRow[]>();
    for (const r of rows) {
      const g = topLevelGroupIdOf(leavesOfShareSlug(r.slug)[0]!);
      groups.set(g, [...(groups.get(g) ?? []), r]);
    }
    rows = [...groups].map(([g, of]) => (of.length === 1 ? of[0]! : { ...row(g as MuscleShareSlug, sum(of.map((r) => r.weight))), parts: of.map(({ slug, weight }) => ({ slug, weight })) }));
  }
  return rows.sort((a, b) => b.weight - a.weight);
}

/** Each row's part of the whole, 0 to 1: the typed ones, then what is left over the others by weight. */
function partsOfWhole(rows: readonly EffortRow[]): number[] {
  const left = 1 - sum(rows.map((r) => r.typed ?? 0)) / 100;
  const open = sum(rows.map((r) => (r.typed === null ? r.weight : 0)));
  return rows.map((r) => (r.typed !== null ? r.typed / 100 : (Math.max(0, left) * r.weight) / open));
}

/** The whole percentages the rows show; at least 1 each, 100 together unless too much was typed. */
export function percentsOf(rows: readonly EffortRow[]): number[] {
  const exact = partsOfWhole(rows).map((p) => p * 100);
  const out = exact.map((p, i) => rows[i]!.typed ?? Math.max(1, Math.floor(p + 1e-9)));
  // What rounding down left over goes to the biggest remainders; what the ones at 1% took too much comes off the biggest.
  const open = rows.map((_, i) => i).filter((i) => rows[i]!.typed === null);
  const by = [...open].sort((a, b) => exact[b]! - out[b]! - (exact[a]! - out[a]!));
  let over = 100 - sum(out);
  for (let k = 0; over > 0 && by.length; k = (k + 1) % by.length, over--) out[by[k]!]!++;
  while (over < 0) {
    const big = open.reduce((a, b) => (out[b]! > out[a]! ? b : a), open[0] ?? -1);
    if (big < 0 || out[big]! <= 1) break;
    out[big]!--;
    over++;
  }
  return out;
}

/** `slug` takes `percent` of the work (null: whatever the others leave it). Once every row was typed, the one typed longest ago gives way. */
export function typeEffort(rows: readonly EffortRow[], slug: string, percent: number | null): EffortRow[] {
  // One muscle does all of it.
  if (rows.length < 2 || !rows.some((r) => r.slug === slug)) return [...rows];
  // The others keep at least 1 each.
  const most = 101 - rows.length;
  const turn = 1 + Math.max(0, ...rows.map((r) => r.turn));
  const next = rows.map((r) => (r.slug === slug ? { ...r, typed: percent === null || percent <= 0 ? null : Math.min(most, Math.round(percent)), turn } : r));
  if (next.some((r) => r.typed === null)) return next;
  const oldest = next.filter((r) => r.slug !== slug).reduce((a, b) => (b.turn < a.turn ? b : a));
  return next.map((r) => (r === oldest ? { ...r, typed: null } : r));
}

/** The rows as they stand now, nothing typed: the start of adding, removing or making them fit. */
const settled = (rows: readonly EffortRow[]): EffortRow[] => {
  if (rows.every((r) => r.typed === null)) return [...rows];
  const now = percentsOf(rows);
  return rows.map((r, i) => ({ ...r, weight: now[i]! / 100, typed: null, turn: 0, ...(r.parts ? { parts: r.parts.map((p) => ({ ...p, weight: (p.weight / r.weight) * (now[i]! / 100) })) } : {}) }));
};

/** The same muscles, brought to 100% in the proportions they show. */
export const fitEffort = (rows: readonly EffortRow[]): EffortRow[] => settled(rows);

/** The rows for these muscles: the kept ones in their proportions, a new one with an even part of the work. */
export function withMuscles(rows: readonly EffortRow[], slugs: readonly MuscleShareSlug[]): EffortRow[] {
  const kept = settled(rows).filter((r) => slugs.includes(r.slug));
  const even = kept.length ? sum(kept.map((r) => r.weight)) / kept.length : 1;
  return [...kept, ...slugs.filter((s) => !kept.some((r) => r.slug === s)).map((slug) => ({ slug, weight: even, typed: null, turn: 0 }))];
}

/** Why the rows can't be saved as they are, or null. */
export function effortProblem(rows: readonly EffortRow[]): string | null {
  if (rows.length === 0) return 'Add at least one muscle';
  const all = sum(percentsOf(rows));
  return all === 100 ? null : `Together they make ${all}%, not 100%`;
}

/** As the store reads them back, so an edit that leaves them alone writes nothing. */
const inOrder = (m: MuscleAllocation) => [...m].sort((a, b) => b.share - a.share || a.slug.localeCompare(b.slug));

/** What is stored: shares that sum to 1. Untouched ones go back exactly as they came. */
export function sharesOf(rows: readonly EffortRow[]): MuscleAllocation {
  const whole = partsOfWhole(rows);
  const total = sum(rows.map((r) => r.weight));
  const asStored = Math.abs(total - 1) < 1e-3 && rows.every((r) => r.typed === null);
  const out = rows.flatMap((r, i) => (r.parts ?? [r]).map((p) => ({ slug: p.slug, share: asStored ? p.weight : Math.max(0.001, Math.round((p.weight / r.weight) * whole[i]! * 1000) / 1000) })));
  if (asStored) return inOrder(out);
  const big = out.reduce((a, b) => (b.share > a.share ? b : a));
  big.share = Math.round((big.share + 1 - sum(out.map((m) => m.share))) * 1000) / 1000;
  return inOrder(out);
}

export const effortLabel = (r: EffortRow) => muscleSlugLabel(r.slug);
