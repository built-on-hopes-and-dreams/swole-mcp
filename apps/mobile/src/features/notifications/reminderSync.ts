import type { DoneOccurrences, RoutineReminder, ScheduledRef } from '@swole/shared';
import { ROUTINE_REMINDER_PREFIX } from '@swole/shared';

/** What a scheduled reminder says and when; a changed one is replaced. */
export const reminderSig = (r: Pick<RoutineReminder, 'fireAt' | 'title' | 'body'>) => `${r.fireAt}|${r.title}|${r.body}`;

/**
 * Which scheduled routine reminders to cancel and which to schedule so the phone holds exactly
 * `planned` (ADR 0025). Other notifications (not `routine:` ids) are left alone.
 */
export function reminderDiff(scheduled: readonly { id: string; sig: string | null }[], planned: readonly RoutineReminder[]) {
  const want = new Map(planned.map((r) => [r.id, reminderSig(r)]));
  const have = new Map(scheduled.filter((s) => s.id.startsWith(ROUTINE_REMINDER_PREFIX)).map((s) => [s.id, s.sig]));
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
