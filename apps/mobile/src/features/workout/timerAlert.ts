import { WorkoutAlert } from '../../../modules/workout-alert';

/**
 * End-of-countdown alert (beeps + vibration over the last 3 s). All timing and playback is native
 * (modules/workout-alert): JS only says when the countdown ends, so a busy JS thread cannot make
 * the beep late. Re-arming (after +/- seconds) replaces the previous schedule.
 */
WorkoutAlert?.prepare();

export function scheduleAlert(endsAt: number | null) {
  if (endsAt === null) WorkoutAlert?.cancel();
  else WorkoutAlert?.arm(endsAt);
}
