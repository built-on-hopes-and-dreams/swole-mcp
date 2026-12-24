import { requireNativeModule } from 'expo';
import { Platform } from 'react-native';

/** The workout-in-progress notification (android/…/WorkoutSessionModule.kt). Android only for now. */
type WorkoutSessionModule = {
  /** "#RRGGBB" from the theme; "" for the system's. */
  setAccent(color: string): void;
  /** Show or update. `restEndsAtMs` 0 = not resting. Times are Date.now() epoch ms. */
  show(title: string, text: string, startedAtMs: number, restEndsAtMs: number, restTotalMs: number, restText: string, restDoneTitle: string, restDoneText: string, link: string): void;
  /** Remove it and any "rest over" alert. */
  stop(): void;
  /** Remove a "rest over" alert (the app came to the front). */
  dismissRestAlert(): void;
};

/** Required on Android (a build without it fails at launch); null on iOS until it gets its Swift side. */
export const WorkoutSession = Platform.OS === 'android' ? requireNativeModule<WorkoutSessionModule>('WorkoutSession') : null;
