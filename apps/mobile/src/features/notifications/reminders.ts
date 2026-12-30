import { AppState, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { LIFESTYLE_REMINDER_PREFIX, NOTIFICATION_CHANNELS, ROUTINE_REMINDER_PREFIX, notificationPath, planRoutineReminders, type DoneOccurrences, type ScheduledRef } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { ROUTINE_TABLES, type RoutineStore } from '../routines/routines';
import { TEMPLATE_TABLES, type TemplateStore } from '../templates/templates';
import type { ActiveWorkoutStore } from '../workout/active';
import { finishedRev } from '../workout/read';
import { oneAtATime, scheduleInStep } from './inStep';
import { createClearGate, staleShownReminders } from './reminderSync';

/** Running syncs, so sign-out can stop them and wait before it clears what they scheduled. */
const syncs = new Set<() => Promise<void>>();
/** Sign-out's clear, ordered before the next user's first scheduling. */
const gate = createClearGate();
/** Resolves once the last sign-out's clear is done: every reminder planning run waits on it first. */
export const afterSignOutClear = () => gate.ready();

/**
 * Routine reminders (ADR 0025): local notifications scheduled with expo-notifications for the
 * next REMINDER_HORIZON_DAYS days, kept exactly in step with the routines. Re-planned when a
 * routine, template or workout changes and each time the app comes to the front, so the window
 * moves on and a workout done early or a deleted template drops its reminder. The OS keeps them
 * across a restart of the phone.
 */
export function startReminderSync(o: { engine: Engine; routines: RoutineStore; templates: TemplateStore; active: ActiveWorkoutStore }): {
  stop: () => void;
  sync: () => void;
} {
  const run = async (stopped: () => boolean) => {
    await afterSignOutClear();
    if (stopped()) return;
    const live = o.routines.live();
    const done = o.routines.doneByRoutine(live);
    const inProgress = o.active.getState().workout?.scheduled ?? null;
    const planned = planRoutineReminders({
      routines: live,
      done,
      templateNames: new Map(o.templates.live().map((t) => [t.id, t.name])),
      now: Date.now(),
      inProgress,
    });
    await dismissStale(new Set(live.map((r) => r.id)), done, inProgress);
    await scheduleInStep({ prefix: ROUTINE_REMINDER_PREFIX, channelId: NOTIFICATION_CHANNELS.reminders.id, planned, path: (r) => notificationPath({ kind: 'routine', id: r.routineId }), stopped });
  };
  const { sync, soon, stop } = oneAtATime('reminders', run);

  void ensureReminderChannel().then(sync);
  let seen = finishedRev(o.engine);
  const subs = [
    o.engine.subscribe([...ROUTINE_TABLES, ...TEMPLATE_TABLES], soon),
    // Only finished workouts move reminders; the running one is followed through `active` below.
    o.engine.subscribe(['workouts'], () => {
      const n = finishedRev(o.engine);
      if (n !== seen) {
        seen = n;
        soon();
      }
    }),
    AppState.addEventListener('change', (s) => s === 'active' && sync()),
  ];
  let inProgress = o.active.getState().workout?.scheduled ?? null;
  const unsubActive = o.active.subscribe((s) => {
    const next = s.workout?.scheduled ?? null;
    if (JSON.stringify(next) !== JSON.stringify(inProgress)) {
      inProgress = next;
      soon();
    }
  });

  const halt = () => {
    subs.forEach((s) => (typeof s === 'function' ? s() : s.remove()));
    unsubActive();
    syncs.delete(halt);
    return stop();
  };
  syncs.add(halt);
  return { sync, stop: () => void halt() };
}

/** Reminders on screen for a workout now done or started, or a routine gone, are taken down. */
async function dismissStale(liveIds: ReadonlySet<string>, done: ReadonlyMap<string, DoneOccurrences>, inProgress: ScheduledRef | null) {
  const shown = await Notifications.getPresentedNotificationsAsync();
  const stale = staleShownReminders(shown.map((n) => n.request.identifier), liveIds, done, inProgress);
  await Promise.all(stale.map((id) => Notifications.dismissNotificationAsync(id)));
}

/** Stops a sync with the others at sign-out (the lifestyle reminders' sync registers here too). */
export const registerReminderSync = (halt: () => Promise<void>) => {
  syncs.add(halt);
  return () => void syncs.delete(halt);
};

/**
 * Signing out: this user's reminders, routine and lifestyle, must not reach whoever signs in next.
 * Stops the syncs first and waits for planning in flight (never an import), so nothing of theirs is
 * scheduled after the clear; the next user's planning waits for the clear (afterSignOutClear).
 */
export function signOutReminders(): Promise<void> {
  return gate.signOut([...syncs], clearReminders);
}

export async function clearReminders() {
  const ours = (id: string) => id.startsWith(ROUTINE_REMINDER_PREFIX) || id.startsWith(LIFESTYLE_REMINDER_PREFIX);
  const [scheduled, shown] = await Promise.all([Notifications.getAllScheduledNotificationsAsync(), Notifications.getPresentedNotificationsAsync()]);
  await Promise.all([
    ...scheduled.filter((n) => ours(n.identifier)).map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
    ...shown.filter((n) => ours(n.request.identifier)).map((n) => Notifications.dismissNotificationAsync(n.request.identifier)),
  ]);
}

/** Android 8+ needs the channels before scheduling; Android 13 asks for permission only after one exists. */
export async function ensureReminderChannel() {
  if (Platform.OS !== 'android') return;
  for (const c of [NOTIFICATION_CHANNELS.reminders, NOTIFICATION_CHANNELS.lifestyle]) await Notifications.setNotificationChannelAsync(c.id, { name: c.name, importance: Notifications.AndroidImportance.DEFAULT });
}
