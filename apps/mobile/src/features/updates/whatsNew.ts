import { whatsNewEntrySchema, type WhatsNewEntry } from '@swole/shared';
import entries from './whatsNew.json';

/**
 * What is new in this app and the ones before it, newest first (ADR 0085). Written with the change itself, in the user's
 * words; the build that carries it, the update that carries it and the release beside a new build all read this one file.
 * CI fails an app change that brings no entry (scripts/check/whats-new.mjs).
 */
export const WHATS_NEW: readonly WhatsNewEntry[] = entries.map((e) => whatsNewEntrySchema.parse(e));

/** The newest entry this app has. */
export const newestHere = (): number => WHATS_NEW[0]!.id;

/** What a release brings that this app doesn't have yet. */
export const newIn = (release: readonly WhatsNewEntry[], have: number = newestHere()): WhatsNewEntry[] => release.filter((e) => e.id > have);

/** The entries with those of one day put together, in their order. */
export const byDay = (entries: readonly WhatsNewEntry[]): WhatsNewEntry[] =>
  entries.reduce<WhatsNewEntry[]>((days, e) => {
    const last = days.at(-1);
    return last?.date === e.date ? [...days.slice(0, -1), { ...last, items: [...last.items, ...e.items] }] : [...days, e];
  }, []);
