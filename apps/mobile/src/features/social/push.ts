import { askForNotifications } from '../notifications/permission';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { NOTIFICATION_CHANNELS } from '@swole/shared';
import { api, json } from '../../api/client';
import { beforeSignOut } from '../../auth/session';
import { z } from 'zod';

/**
 * Friend pushes (S15, ADR 0029). The phone tells the API its Expo push token whenever the app is
 * open with notifications allowed; the API sends through Expo, which hands Android's to Firebase
 * Cloud Messaging. Without the Firebase file in the build Android has no token: the in-app list
 * still works and nothing else changes.
 */
const projectId: string | undefined = Constants.expoConfig?.extra?.eas?.projectId;
const ok = z.object({ result: z.string() });
let current: string | null = null;

async function ensureSocialChannel() {
  if (Platform.OS !== 'android') return;
  const c = NOTIFICATION_CHANNELS.social;
  await Notifications.setNotificationChannelAsync(c.id, { name: c.name, importance: Notifications.AndroidImportance.DEFAULT });
}

/** Sends this phone's token to the API. Asks for nothing: permission is asked where it explains itself. */
export async function registerForFriendPushes(): Promise<void> {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') return;
  try {
    if (!(await Notifications.getPermissionsAsync()).granted) return;
    await ensureSocialChannel();
    const { data } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    if (!data) return;
    await api('/v1/social/push-token', ok, json('PUT', { token: data, platform: Platform.OS }));
    current = data;
  } catch {
    // No Firebase file, no network, or Expo's push service down: try again next time the app opens.
  }
}

// The next person on this phone must not get this user's pushes.
beforeSignOut(async () => {
  const token = current;
  current = null;
  if (token) await api('/v1/social/push-token', ok, json('DELETE', { token }));
});

/** Asks for notifications (once, when they start to matter) and, once allowed, sends the token straight away. */
export async function askForFriendPushes(): Promise<void> {
  if (await askForNotifications()) await registerForFriendPushes();
}
