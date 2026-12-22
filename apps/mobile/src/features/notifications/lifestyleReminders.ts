/**
 * Lifestyle reminders on the phone (X-11): weigh-in, meal logging (one per meal slot), morning
 * check-in and the daily stack, each off until turned on in Profile, Lifestyle. Local notifications through expo-notifications
 * like routine reminders (ADR 0025), planned by the shared planLifestyleReminders from this phone's
 * store and kept exactly in step: re-planned when the settings, the stacks or what they ask for
 * change (a weigh-in or check-in an agent logs through MCP included), each time the app comes to the
 * front, and by the background task while the app stays closed. A reminder on screen for something
 * since done is taken down.
 */
import { AppState } from 'react-native';
import * as Notifications from 'expo-notifications';
import { LIFESTYLE_REMINDER_PREFIX, NOTIFICATION_CHANNELS, notificationPath } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { deviceTimeZone } from '../routines/form';
import { LIFESTYLE_REMINDER_TABLES, lifestylePlan } from './lifestylePlan';
import { afterSignOutClear, registerReminderSync } from './reminders';
import { reminderDiff, reminderSig, staleShownLifestyle } from './reminderSync';

/**
 * Brings the phone's scheduled lifestyle reminders in step with the plan and takes down shown ones
 * that no longer apply. The background task calls this alone; the app runs it through the sync below.
 */
export async function planReminders(engine: Engine, stopped: () => boolean): Promise<void> {
  // The last sign-out's clear first: this user's reminders are scheduled only after it.
  await afterSignOutClear();
  if (stopped()) return;
  const { planned, on, done } = lifestylePlan(engine, deviceTimeZone());
  const shown = await Notifications.getPresentedNotificationsAsync();
  await Promise.all(staleShownLifestyle(shown.map((n) => n.request.identifier), on, done).map((id) => Notifications.dismissNotificationAsync(id)));
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const { cancel, schedule } = reminderDiff(
    scheduled.map((n) => ({ id: n.identifier, sig: typeof n.content.data?.sig === 'string' ? n.content.data.sig : null })),
    planned,
    LIFESTYLE_REMINDER_PREFIX,
  );
  if (stopped()) return;
  await Promise.all(cancel.map((id) => Notifications.cancelScheduledNotificationAsync(id)));
  for (const r of schedule) {
    if (stopped()) return;
    await Notifications.scheduleNotificationAsync({
      identifier: r.id,
      content: { title: r.title, body: r.body, data: { path: notificationPath({ kind: 'lifestyle', reminder: r.kind }), sig: reminderSig(r) } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.fireAt, channelId: NOTIFICATION_CHANNELS.lifestyle.id },
    });
  }
}

/** Keeps the lifestyle reminders in step while the app runs (one run at a time; changes during a run get one more). */
export function startLifestyleReminderSync(engine: Engine): { stop: () => void; sync: () => void } {
  let stopped = false;
  let running: Promise<void> | null = null;
  let again = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const sync = () => {
    if (stopped) return;
    if (running) {
      again = true;
      return;
    }
    running = planReminders(engine, () => stopped)
      .catch((e) => console.warn('lifestyle reminders: sync failed', e))
      .finally(() => {
        running = null;
        if (again) {
          again = false;
          sync();
        }
      });
  };
  // Writes come in bursts (a meal of five foods): one run after they settle.
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(sync, SETTLE_MS);
  };
  sync();
  const unsub = engine.subscribe([...LIFESTYLE_REMINDER_TABLES], soon);
  const app = AppState.addEventListener('change', (s) => s === 'active' && sync());
  const halt = () => {
    stopped = true;
    clearTimeout(timer);
    unsub();
    app.remove();
    unregister();
    return running ?? Promise.resolve();
  };
  const unregister = registerReminderSync(halt);
  return { sync, stop: () => void halt() };
}

/** How long writes must settle before a re-plan: the routine reminders' own wait. */
const SETTLE_MS = 800;
