import { AppState } from 'react-native';
import { notificationPath } from '@swole/shared';
import { WorkoutSession } from '../../../modules/workout-session';
import type { ExerciseLibrary } from '../exercises/library';
import type { ActiveWorkoutStore } from '../workout/active';
import { workoutTimer } from '../workout/timer';
import { sameView, sessionView, type SessionView } from './sessionView';
import { NOTIFICATION_SCHEME } from './links';

/**
 * Keeps the workout notification in step with the running workout and the rest timer (ADR 0025).
 * Sends only changes; the native side redraws the countdown and its bar every second by itself.
 * Opening the app clears a "rest over" alert: it has been seen.
 *
 * Unsubscribing does not stop the notification: React unmounts when Android destroys the activity
 * (app swiped away, reclaimed in the background), and the workout goes on. Only the workout ending
 * stops it, and sign-out (`NotificationsHost`). The first sync with no workout clears whatever a
 * previous run of the app left behind.
 */
export function startWorkoutSession(active: ActiveWorkoutStore, library: Pick<ExerciseLibrary, 'counted'>): () => void {
  const native = WorkoutSession;
  if (!native) return () => {};
  const link = `${NOTIFICATION_SCHEME}://${notificationPath({ kind: 'active-workout' })}`;
  let shown: SessionView | null = null;
  let synced = false;

  const sync = () => {
    const w = active.getState().workout;
    if (!w || w.endedAt) {
      if (shown || !synced) native.stop();
      shown = null;
      synced = true;
      return;
    }
    synced = true;
    const view = sessionView(w, workoutTimer.get(), library.counted());
    if (sameView(view, shown)) return;
    shown = view;
    native.show(view.title, view.text, view.startedAtMs, view.restEndsAtMs, view.restTotalMs, view.restText, view.restDoneTitle, view.restDoneText, link);
  };

  const subs = [
    active.subscribe(sync),
    workoutTimer.subscribe(sync),
    AppState.addEventListener('change', (s) => {
      if (s === 'active') native.dismissRestAlert();
    }),
  ];
  sync();
  return () => {
    subs.forEach((u) => (typeof u === 'function' ? u() : u.remove()));
  };
}
