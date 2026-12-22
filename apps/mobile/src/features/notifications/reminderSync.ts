import type { DoneOccurrences, ScheduledRef } from '@swole/shared';
import { ROUTINE_REMINDER_PREFIX, parseLifestyleReminderId, type ReminderTarget } from '@swole/shared';

/** A reminder as scheduled: its id, when, and what it says. */
export interface Planned {
  id: string;
  fireAt: number;
  title: string;
  body: string;
}

/** What a scheduled reminder says and when; a changed one is replaced. */
export const reminderSig = (r: Pick<Planned, 'fireAt' | 'title' | 'body'>) => `${r.fireAt}|${r.title}|${r.body}`;

/**
 * Which scheduled reminders of one family (ids starting `prefix`: `routine:` or `lifestyle:`) to
 * cancel and which to schedule so the phone holds exactly `planned` (ADR 0025). Other notifications
 * are left alone.
 */
export function reminderDiff<R extends Planned>(scheduled: readonly { id: string; sig: string | null }[], planned: readonly R[], prefix: string) {
  const want = new Map(planned.map((r) => [r.id, reminderSig(r)]));
  const have = new Map(scheduled.filter((s) => s.id.startsWith(prefix)).map((s) => [s.id, s.sig]));
  return {
    cancel: [...have].filter(([id, sig]) => want.get(id) !== sig).map(([id]) => id),
    schedule: planned.filter((r) => have.get(r.id) !== want.get(r.id)),
  };
}

/**
 * Routine reminders still on screen that no longer apply: their workout is done or under way, or
 * their routine is gone (ended or deleted). Ids are `routine:<routineId>:<occurrence>`.
 */
export function staleShownReminders(
  shownIds: readonly string[],
  liveRoutineIds: ReadonlySet<string>,
  done: ReadonlyMap<string, DoneOccurrences>,
  inProgress: ScheduledRef | null,
): string[] {
  return shownIds.filter((id) => {
    if (!id.startsWith(ROUTINE_REMINDER_PREFIX)) return false;
    const rest = id.slice(ROUTINE_REMINDER_PREFIX.length);
    const cut = rest.lastIndexOf(':');
    const routineId = rest.slice(0, cut);
    const occurrence = Number(rest.slice(cut + 1));
    if (cut < 0 || !Number.isInteger(occurrence)) return false;
    if (!liveRoutineIds.has(routineId)) return true;
    if (inProgress?.routineId === routineId && inProgress.occurrence === occurrence) return true;
    return done.get(routineId)?.has(occurrence) ?? false;
  });
}

/**
 * Lifestyle reminders still on screen that no longer apply (X-11): what they asked for is done that
 * day (`done`), or their kind or meal slot reminder was turned off.
 */
export function staleShownLifestyle(shownIds: readonly string[], on: (target: ReminderTarget) => boolean, done: (target: ReminderTarget, day: string) => boolean): string[] {
  return shownIds.filter((id) => {
    const r = parseLifestyleReminderId(id);
    return r != null && (!on(r) || done(r, r.day));
  });
}

/**
 * Sign-out's clear of the leaving user's reminders, ordered before any scheduling for the next user:
 * `signOut` halts the running syncs (each resolves once its planning in flight is done, never waiting
 * for an import), then clears; `ready()` resolves once the last sign-out's clear is done, and every
 * planning run waits on it before it reads or schedules anything. A late clear can't wipe the next
 * user's reminders: theirs are scheduled only after it.
 */
export function createClearGate() {
  let clearing: Promise<void> = Promise.resolve();
  return {
    signOut(halts: readonly (() => Promise<void>)[], clear: () => Promise<void>): Promise<void> {
      // Every halt is called now, before anything awaits, so no planning starts for the leaving user after this.
      const halted = Promise.all(halts.map((h) => h().catch(() => {})));
      clearing = halted.then(clear).catch((e: unknown) => console.warn('reminders: clear failed', e));
      return clearing;
    },
    ready: (): Promise<void> => clearing,
  };
}
