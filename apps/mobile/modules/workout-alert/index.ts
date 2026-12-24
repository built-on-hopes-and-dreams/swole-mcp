import { requireNativeModule } from 'expo';
import { Platform } from 'react-native';

/** The beeps, vibration and words of a running timer, played natively (android/…/WorkoutAlertModule.kt). Android only for now. */
type WorkoutAlertModule = {
  /** Preload the clip so the first alert starts instantly. */
  prepare(): void;
  /** Plays a run in place of whatever was scheduled: JSON of a `RunSounds` (features/workout/timer.ts). */
  schedule(plan: string): void;
  /** Disarm and stop any alert in progress. */
  cancel(): void;
  /** "ready", "none" (no English voice on this phone) or "starting"; asking also wakes the voice. */
  voice(): 'ready' | 'none' | 'starting';
  /** Says a line now. */
  say(text: string): void;
};

/** Required on Android (a build without it fails at launch); null on iOS until it gets its Swift side. */
export const WorkoutAlert = Platform.OS === 'android' ? requireNativeModule<WorkoutAlertModule>('WorkoutAlert') : null;
