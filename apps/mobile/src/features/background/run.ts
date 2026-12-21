import { deviceDay } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { autoLogStacks } from '../diet/autoStacks';

export interface BackgroundSteps {
  /** Import from the phone's health store and write back (features/health/service.ts). */
  syncHealth: (engine: Engine, o: { background: boolean }) => Promise<void>;
  /** Re-plan the lifestyle reminders (features/notifications/lifestyleReminders.ts); stops scheduling once `stopped()`. */
  planReminders: (engine: Engine, stopped: () => boolean) => Promise<void>;
}

/**
 * One background run on a user's engine, in order: today's stacks that log themselves (D-11, the same
 * function the Lifestyle tab runs, so a phone that logged one today never logs it again), the health
 * store import and write-back, the reminders, then one push and pull with the stored session (a failure
 * stays in the sync status; everything waits on the phone for the next foreground).
 */
export async function backgroundRun(engine: Engine, steps: BackgroundSteps, stopped: () => boolean): Promise<void> {
  // A sign-out while the run is under way stops it before its next step: nothing more is written,
  // scheduled or sent for the user who left (signOutReminders waits for the run, then clears).
  if (stopped()) return;
  await autoLogStacks(engine, deviceDay(engine.now()));
  if (stopped()) return;
  await steps.syncHealth(engine, { background: true });
  if (stopped()) return;
  await steps.planReminders(engine, stopped);
  if (stopped()) return;
  await engine.sync();
}
