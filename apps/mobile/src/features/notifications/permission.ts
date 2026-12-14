import * as Notifications from 'expo-notifications';
import { ensureReminderChannel } from './reminders';

/**
 * Asks for permission to show notifications (Android 13+, iOS), at a moment that explains itself:
 * the first workout started, or a reminder turned on. Asks only while the system still lets us;
 * a "no" is respected and the app works the same without them.
 */
export async function askForNotifications(): Promise<boolean> {
  try {
    await ensureReminderChannel();
    const now = await Notifications.getPermissionsAsync();
    if (now.granted) return true;
    if (!now.canAskAgain) return false;
    return (await Notifications.requestPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

export async function notificationsAllowed(): Promise<boolean> {
  try {
    return (await Notifications.getPermissionsAsync()).granted;
  } catch {
    return false;
  }
}
