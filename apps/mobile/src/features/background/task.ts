/**
 * The background task (lifestyle 2.8 "When", D-11, X-11): with expo-background-task the OS wakes the
 * app now and then, even when it was closed, and this runs for the user signed in on the phone, without
 * React or the screens: logs today's stacks that log themselves, imports from Health Connect or Apple
 * Health (when the user allowed background reading) and writes back, re-plans the lifestyle reminders,
 * and pushes and pulls once with the stored session. If the session can't refresh, everything is kept
 * on the phone and goes at the next foreground. The OS decides when it runs; the foreground import on
 * opening the app is what makes last night show at once.
 *
 * The task is defined when this module loads, which the root layout does at the top of the bundle, as
 * expo-task-manager requires (the OS may start the JS bundle for the task alone).
 */
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { onSignOut, useSession } from '../../auth/session';
import { withUserData } from '../../data/open';
import { syncHealth } from '../health/service';
import { planReminders } from '../notifications/lifestyleReminders';
import { registerReminderSync } from '../notifications/reminders';
import { backgroundRun } from './run';

export const BACKGROUND_TASK = 'swole-background-sync';

/**
 * The shortest wait the app asks between runs, in minutes. The OS stretches it to save battery (Android's
 * WorkManager never runs a periodic job more often than every 15 minutes). An hour keeps a night's
 * import, the day's stacks and the reminders close to their time without asking for many wakeups.
 */
export const BACKGROUND_INTERVAL_MIN = 60;

TaskManager.defineTask(BACKGROUND_TASK, async () => {
  const userId = useSession.getState().user?.id;
  if (!userId) return BackgroundTask.BackgroundTaskResult.Success;
  // Stops with the reminder syncs at sign-out (signOutReminders waits for the run before it clears), and
  // whenever the signed-in user is no longer the one the run started for.
  let halted = false;
  let running: Promise<void> | null = null;
  const unregister = registerReminderSync(() => {
    halted = true;
    return running ?? Promise.resolve();
  });
  const stopped = () => halted || useSession.getState().user?.id !== userId;
  try {
    running = withUserData(userId, (engine) => backgroundRun(engine, { syncHealth, planReminders }, stopped));
    await running;
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch (e) {
    console.warn('background: run failed', e);
    return BackgroundTask.BackgroundTaskResult.Failed;
  } finally {
    unregister();
  }
});

/** Asks the OS to run the task while someone is signed in (once per install; a second call changes nothing). */
export async function registerBackgroundTask(): Promise<void> {
  if ((await BackgroundTask.getStatusAsync()) !== BackgroundTask.BackgroundTaskStatus.Available) return;
  if (await TaskManager.isTaskRegisteredAsync(BACKGROUND_TASK)) return;
  await BackgroundTask.registerTaskAsync(BACKGROUND_TASK, { minimumInterval: BACKGROUND_INTERVAL_MIN });
}

/** Signing out: no one's data to work on until someone signs in again. */
export async function unregisterBackgroundTask(): Promise<void> {
  if (await TaskManager.isTaskRegisteredAsync(BACKGROUND_TASK)) await BackgroundTask.unregisterTaskAsync(BACKGROUND_TASK);
}
onSignOut(() => void unregisterBackgroundTask().catch((e) => console.warn('background: unregister failed', e)));
