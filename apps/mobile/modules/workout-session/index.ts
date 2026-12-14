import { requireOptionalNativeModule } from 'expo';

/** The workout-in-progress notification (android/…/WorkoutSessionModule.kt). Android only for now. */
type WorkoutSessionModule = {
  /** "#RRGGBB" from the theme; "" for the system's. */
  setAccent(color: string): void;
  /** Show or update. `restEndsAtMs` 0 = not resting. Times are Date.now() epoch ms. */
  show(title: string, text: string, startedAtMs: number, restEndsAtMs: number, restTotalMs: number, restText: string, restDoneText: string, link: string): void;
  /** Remove it and any "rest over" alert. */
  stop(): void;
  /** Remove a "rest over" alert (the app came to the front). */
  dismissRestAlert(): void;
};

/** null where the native module is not built (iOS until it gets its Swift side, an old dev build). */
export const WorkoutSession = requireOptionalNativeModule<WorkoutSessionModule>('WorkoutSession');
