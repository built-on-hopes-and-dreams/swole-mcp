/**
 * Which day the Lifestyle tab and its screens show (X-2: arrows and a calendar move between days).
 * One choice for the tab, Food day and Log food, kept in memory: null follows today, so the tab moves
 * to the new day at midnight by itself. Days are the phone's local dates (lifestyle 2.3).
 */
import { useSyncExternalStore } from 'react';
import { addDays, deviceDay, localIsoTime } from '@swole/shared';
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';

export const lifestyleDay = createStore<{ picked: string | null }>(() => ({ picked: null }));

/** Today on this phone. */
export const today = (now = new Date()) => deviceDay(now);

/** Shows another day; today (or a day after it) follows today again. */
export function pickDay(day: string, now = new Date()): void {
  lifestyleDay.setState({ picked: day >= today(now) ? null : day });
}

/** The day shown: the one picked, else today. Re-renders at midnight while it follows today. */
export function useShownDay(): string {
  const picked = useStore(lifestyleDay, (s) => s.picked);
  const now = useToday();
  return picked ?? now;
}

/** Today on this phone, re-rendering at midnight (the Progress tab's ranges end on it). */
export const useToday = (): string => useSyncExternalStore(subscribeMidnight, () => today());

let midnightTimer: ReturnType<typeof setTimeout> | null = null;
const midnightFns = new Set<() => void>();
function subscribeMidnight(fn: () => void) {
  midnightFns.add(fn);
  const arm = () => {
    const d = new Date();
    const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() - d.getTime();
    midnightTimer = setTimeout(() => {
      midnightFns.forEach((f) => f());
      arm();
    }, next + 50);
  };
  if (midnightFns.size === 1) arm();
  return () => {
    midnightFns.delete(fn);
    if (!midnightFns.size && midnightTimer) clearTimeout(midnightTimer);
  };
}

const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

/** "Today", "Yesterday", else "Mon, 14 Dec". */
export function dayTitle(day: string, now = new Date()): string {
  const t = today(now);
  if (day === t) return 'Today';
  if (day === addDays(t, -1)) return 'Yesterday';
  return WEEKDAY.format(new Date(`${day}T12:00:00`));
}

/** The same inside a sentence: "today", "yesterday", else "Mon, 14 Dec", which keeps its capitals. */
export function dayInWords(day: string, now = new Date()): string {
  const title = dayTitle(day, now);
  return title === 'Today' || title === 'Yesterday' ? title.toLowerCase() : title;
}

/**
 * When an entry logged on `day` happened, with the phone's offset (lifestyle 2.3: dated writes carry
 * the offset where they happened): now on today; on an earlier day, the meal's usual time, else
 * the current clock time on that day.
 */
export function atOnDay(day: string, now: Date, usualTime?: string | null): string {
  const local = localIsoTime(now);
  if (day === local.slice(0, 10)) return local;
  const time = usualTime ? `${usualTime}:00.000` : local.slice(11, 23);
  return `${day}T${time}${local.slice(23)}`;
}
