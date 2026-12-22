import { deviceDay } from '@swole/shared';
import type { Engine } from '../../data/engine';
import type { UserDataHost } from '../../data/userData';
import { autoLogStacks } from '../diet/autoStacks';

export interface BackgroundSteps {
  /** Import from the phone's health store and write back (features/health/service.ts); stops between kinds and batches once `stopped()`. */
  syncHealth: (engine: Engine, o: { background: boolean; stopped: () => boolean }) => Promise<void>;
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
  // scheduled or sent for the user who left (signOutReminders waits only for reminder planning in flight, then clears).
  if (stopped()) return;
  await autoLogStacks(engine, deviceDay(engine.now()));
  if (stopped()) return;
  await steps.syncHealth(engine, { background: true, stopped });
  if (stopped()) return;
  await steps.planReminders(engine, stopped);
  if (stopped()) return;
  await engine.sync();
}

/**
 * A background run's stop at sign-out: `stopped()` ends the run before its next step (and the import
 * between kinds and batches); `halt()` resolves as soon as no reminder planning is in flight, so the
 * sign-out's clear never waits for an import and nothing is scheduled after it. `plan` wraps the
 * reminder step so the halt knows when it runs.
 */
export function runStop(planReminders: BackgroundSteps['planReminders']) {
  let halted = false;
  let planning: Promise<void> | null = null;
  return {
    stopped: () => halted,
    halt: (): Promise<void> => {
      halted = true;
      return planning ?? Promise.resolve();
    },
    plan: (engine: Engine, stopped: () => boolean): Promise<void> => {
      const p = planReminders(engine, stopped).finally(() => {
        if (planning === p) planning = null;
      });
      planning = p;
      return p;
    },
  };
}

/**
 * The background task's run for a user, on a lease from the user data host (ADR 0058): the files the
 * screens have open when they are up, else an open of its own that screens starting meanwhile share
 * (one opening, one connection). Sign-out or another account halts it through the lease (`stop.halt`);
 * it also stops once `signedInAs()` is someone else. The lease ends with the run, and the files close
 * a turn later if nothing else holds them.
 */
export async function backgroundRunFor(
  host: Pick<UserDataHost, 'acquire'>,
  userId: string,
  steps: Omit<BackgroundSteps, 'planReminders'>,
  stop: ReturnType<typeof runStop>,
  signedInAs: () => string | undefined,
): Promise<void> {
  const lease = host.acquire(userId, { name: 'background run', halt: stop.halt });
  try {
    const { engine } = await lease.ready;
    await backgroundRun(engine, { ...steps, planReminders: stop.plan }, () => stop.stopped() || signedInAs() !== userId);
  } finally {
    lease.release();
  }
}
