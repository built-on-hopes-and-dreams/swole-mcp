/** What the routine and the lifestyle reminders share: scheduling exactly what is planned, one run at a time. */
import * as Notifications from 'expo-notifications';
import { reminderDiff, reminderSig, type Planned } from './reminderSync';

/** Brings the phone's scheduled notifications named `prefix` in step with `planned`. Stops between steps once `stopped`. */
export async function scheduleInStep<R extends Planned>(o: { prefix: string; channelId: string; planned: readonly R[]; path: (r: R) => string; stopped: () => boolean }): Promise<void> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const { cancel, schedule } = reminderDiff(
    scheduled.map((n) => ({ id: n.identifier, sig: typeof n.content.data?.sig === 'string' ? n.content.data.sig : null })),
    o.planned,
    o.prefix,
  );
  if (o.stopped()) return;
  await Promise.all(cancel.map((id) => Notifications.cancelScheduledNotificationAsync(id)));
  for (const r of schedule) {
    if (o.stopped()) return;
    await Notifications.scheduleNotificationAsync({
      identifier: r.id,
      content: { title: r.title, body: r.body, data: { path: o.path(r), sig: reminderSig(r) } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.fireAt, channelId: o.channelId },
    });
  }
}

/** How long writes must settle before a re-plan: they come in bursts (a meal of five foods). */
const SETTLE_MS = 800;

/** Runs `run` one at a time; changes during a run get one more run after it. `stop` resolves once the run under way has ended. */
export function oneAtATime(what: string, run: (stopped: () => boolean) => Promise<void>) {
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
    running = run(() => stopped)
      .catch((e) => console.warn(`${what}: sync failed`, e))
      .finally(() => {
        running = null;
        if (again) {
          again = false;
          sync();
        }
      });
  };
  return {
    sync,
    soon: () => {
      clearTimeout(timer);
      timer = setTimeout(sync, SETTLE_MS);
    },
    stop: (): Promise<void> => {
      stopped = true;
      clearTimeout(timer);
      return running ?? Promise.resolve();
    },
  };
}
