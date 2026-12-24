import { requireNativeModule } from 'expo';
import { Platform } from 'react-native';

/** What the notification shows. Times are Date.now() epoch ms. */
export type SessionState = {
  title: string;
  text: string;
  startedAtMs: number;
  /** 0 = not resting. */
  restEndsAtMs: number;
  restTotalMs: number;
  restText: string;
  /** The alert when the rest ends, with the app away. */
  restDoneTitle: string;
  restDoneText: string;
  /** What a tap opens. */
  link: string;
};

/** The workout-in-progress notification (android/…/WorkoutSessionModule.kt). Android only for now. */
type WorkoutSessionModule = {
  /** "#RRGGBB" from the theme; "" for the system's. */
  setAccent(color: string): void;
  /** Show or update, with a `SessionState` as JSON (a native function takes at most eight arguments). */
  show(state: string): void;
  /** Remove it and any "rest over" alert. */
  stop(): void;
  /** Remove a "rest over" alert (the app came to the front). */
  dismissRestAlert(): void;
};

/** Required on Android (a build without it fails at launch); null on iOS until it gets its Swift side. */
export const WorkoutSession = Platform.OS === 'android' ? requireNativeModule<WorkoutSessionModule>('WorkoutSession') : null;
