import { requireOptionalNativeModule } from 'expo';

/** Native end-of-countdown beep + vibration (android/…/WorkoutAlertModule.kt). Android only for now. */
type WorkoutAlertModule = {
  /** Preload the clip so the first alert starts instantly. */
  prepare(): void;
  /** Arm (or re-arm) for a countdown ending at `endsAtMs` (Date.now() clock); fires 3 s before. */
  arm(endsAtMs: number): void;
  /** Disarm and stop any alert in progress. */
  cancel(): void;
};

/** null where the native module is not built (iOS until it gets its Swift side). */
export const WorkoutAlert = requireOptionalNativeModule<WorkoutAlertModule>('WorkoutAlert');
