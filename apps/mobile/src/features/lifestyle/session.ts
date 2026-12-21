/**
 * What the lifestyle screens keep in memory between screens (the Log food tray, the day picked, the
 * Undo snackbar) belongs to the signed-in user: it ends with their user scope, so another account on
 * the phone never sees the last one's tray (their own foods' ids), picked day or an Undo bound to the
 * last engine.
 */
import { lifestyleDay } from '../diet/days';
import { tray } from '../diet/tray';
import { snackbar } from '../../ui/snackbar/snackbar';

export function endLifestyleSession(): void {
  tray.clear();
  lifestyleDay.setState({ picked: null });
  snackbar.dismiss();
}
