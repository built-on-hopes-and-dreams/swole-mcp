/**
 * Lifestyle reminders on the phone (X-11): weigh-in, meal logging (one per meal slot), morning
 * check-in and the daily stack, each off until turned on where its subject is (ADR 0109). Local notifications through expo-notifications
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
import { oneAtATime, scheduleInStep } from './inStep';
import { staleShownLifestyle } from './reminderSync';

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
  await scheduleInStep({ prefix: LIFESTYLE_REMINDER_PREFIX, channelId: NOTIFICATION_CHANNELS.lifestyle.id, planned, path: (r) => notificationPath({ kind: 'lifestyle', reminder: r.kind }), stopped });
}

/** Keeps the lifestyle reminders in step while the app runs (one run at a time; changes during a run get one more). */
export function startLifestyleReminderSync(engine: Engine): { stop: () => void; sync: () => void } {
  const { sync, soon, stop } = oneAtATime('lifestyle reminders', (stopped) => planReminders(engine, stopped));
  sync();
  const unsub = engine.subscribe([...LIFESTYLE_REMINDER_TABLES], soon);
  const app = AppState.addEventListener('change', (s) => s === 'active' && sync());
  const halt = () => {
    unsub();
    app.remove();
    unregister();
    return stop();
  };
  const unregister = registerReminderSync(halt);
  return { sync, stop: () => void halt() };
}
