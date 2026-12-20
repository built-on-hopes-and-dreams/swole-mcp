/**
 * One truth per day (lifestyle principle 8, 2.8 "Preferred source"). When two sources report the
 * same weigh-in (within BODY.sameWeighInMs) or the same night (overlapping more than
 * SLEEP.sameSleepOverlap of the shorter session), the preferred source's record is shown and the
 * other kept hidden. Nothing is merged across sources. The preferred source for a kind is the one
 * the user picked, else the first linked (2.14).
 */
import { BODY, SLEEP } from './lifestyle-constants.ts';

export interface SourceRank {
  /** The user's pick for this kind (source_preferences), if any. */
  preferred: string | null;
  /** Sources in the order they were linked (first linked first). */
  linked: readonly string[];
}

/**
 * The rank for a data kind: the user's pick (source_preferences), then the linked sources in the
 * order they were linked, the account's manual source last. `sources` in linking order.
 */
export function rankFor(dataKind: string, preferences: readonly { dataKind: string; sourceId: string }[], sources: readonly { id: string; kind: string }[]): SourceRank {
  return {
    preferred: preferences.find((p) => p.dataKind === dataKind)?.sourceId ?? null,
    linked: [...sources.filter((s) => s.kind !== 'manual'), ...sources.filter((s) => s.kind === 'manual')].map((s) => s.id),
  };
}

/** Lower is better: the pick, then linking order, then any unknown source. */
export function sourceOrder(rank: SourceRank): (sourceId: string) => number {
  return (s) => (s === rank.preferred ? -1 : rank.linked.indexOf(s) >= 0 ? rank.linked.indexOf(s) : rank.linked.length);
}

/** Records shown: of each cluster of duplicates (`same` pairs), the best source's one. Order is kept. */
function pick<T extends { sourceId: string }>(items: readonly T[], same: (a: T, b: T) => boolean, rank: SourceRank): { shown: T[]; hidden: T[] } {
  const order = sourceOrder(rank);
  const hidden = new Set<T>();
  for (let i = 0; i < items.length; i++)
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i]!;
      const b = items[j]!;
      if (a.sourceId === b.sourceId || !same(a, b)) continue;
      hidden.add(order(a.sourceId) <= order(b.sourceId) ? b : a);
    }
  return { shown: items.filter((x) => !hidden.has(x)), hidden: items.filter((x) => hidden.has(x)) };
}

export function preferredWeighIns<T extends { sourceId: string; at: string }>(items: readonly T[], rank: SourceRank) {
  return pick(items, (a, b) => Math.abs(Date.parse(a.at) - Date.parse(b.at)) <= BODY.sameWeighInMs, rank);
}

/** Share of the shorter session that two sessions overlap. */
export function overlapShare(a: { startAt: string; endAt: string }, b: { startAt: string; endAt: string }): number {
  const s = Math.max(Date.parse(a.startAt), Date.parse(b.startAt));
  const e = Math.min(Date.parse(a.endAt), Date.parse(b.endAt));
  const shorter = Math.min(Date.parse(a.endAt) - Date.parse(a.startAt), Date.parse(b.endAt) - Date.parse(b.startAt));
  return e > s && shorter > 0 ? (e - s) / shorter : 0;
}

export function preferredSleep<T extends { sourceId: string; startAt: string; endAt: string }>(items: readonly T[], rank: SourceRank) {
  return pick(items, (a, b) => overlapShare(a, b) > SLEEP.sameSleepOverlap, rank);
}

/** A day's steps: the preferred source's count when several sources counted that day (one truth per day; nothing is added up). */
export function preferredSteps<T extends { sourceId: string; steps: number }>(items: readonly T[], rank: SourceRank): T | null {
  const order = sourceOrder(rank);
  return [...items].sort((a, b) => order(a.sourceId) - order(b.sourceId) || a.sourceId.localeCompare(b.sourceId))[0] ?? null;
}
