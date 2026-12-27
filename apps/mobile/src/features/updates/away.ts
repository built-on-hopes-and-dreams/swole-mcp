/**
 * Updates while the app is closed (the background task, ADR 0085): a code update is downloaded, so the app's next start has it,
 * and a new Android build, which only the user can install, is told once in a notification.
 */
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import Storage from 'expo-sqlite/kv-store';
import { NOTIFICATION_CHANNELS, notificationPath } from '@swole/shared';
import { updater } from './phone';

/** The newest build the user was told about. */
const TOLD = 'updates.told';

export async function lookWhileAway(): Promise<void> {
  await updater.look();
  const { build } = updater.getState();
  if (Platform.OS !== 'android' || !build || Number(Storage.getItemSync(TOLD) ?? 0) >= build.build) return;
  if (!(await Notifications.getPermissionsAsync()).granted) return;
  const c = NOTIFICATION_CHANNELS.updates;
  await Notifications.setNotificationChannelAsync(c.id, { name: c.name, importance: Notifications.AndroidImportance.DEFAULT });
  await Notifications.scheduleNotificationAsync({
    identifier: c.id,
    content: { title: 'New version of Swole', body: build.whatsNew[0]!.items[0]!, data: { path: notificationPath({ kind: 'updates' }) } },
    trigger: { channelId: c.id },
  });
  Storage.setItemSync(TOLD, String(build.build));
}
