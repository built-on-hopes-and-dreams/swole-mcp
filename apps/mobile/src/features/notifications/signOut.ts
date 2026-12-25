/**
 * Whatever the next user is, nothing of this one's stays on the lock screen or goes off later. Loaded by the app's
 * entry file (`index.ts`), not a screen: a sign-in can also end in the background run, with no screen there.
 */
import { WorkoutSession } from '../../../modules/workout-session';
import { onSignOut } from '../../auth/session';
import { workoutTimer } from '../workout/timer';
import { signOutReminders } from './reminders';

onSignOut(() => {
  WorkoutSession?.stop();
  workoutTimer.reset();
  void signOutReminders().catch((e) => console.warn('sign-out: reminders not cleared', e));
});
