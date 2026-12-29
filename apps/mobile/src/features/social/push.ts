import { askForNotifications, onNotificationsAllowed } from '../notifications/permission';
import { AppState, Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { NOTIFICATION_CHANNELS, PUSH_TOKEN_PATH } from '@swole/shared';
import { api, json } from '../../api/client';
import { beforeSignOut } from '../../auth/session';
import { onReconnect } from '../../lib/connection';
import { z } from 'zod';
import { createPushRegistration } from './pushRegistration';

/**
 * Friend pushes (S15, ADR 0029). The phone tells the API its Expo push token whenever the app is
 * open with notifications allowed; the API sends through Expo, which hands Android's to Firebase
 * Cloud Messaging. Without the Firebase file in the build Android has no token: the in-app list
 * still works and nothing else changes.
 */
const projectId: string | undefined = Constants.expoConfig?.extra?.eas?.projectId;

async function ensureSocialChannel() {
  if (Platform.OS !== 'android') return;
  const c = NOTIFICATION_CHANNELS.social;
  await Notifications.setNotificationChannelAsync(c.id, { name: c.name, importance: Notifications.AndroidImportance.DEFAULT });
}

export const friendPushes = createPushRegistration({
  // Asks for nothing: permission is asked where it explains itself.
  token: async () => {
    if (Platform.OS !== 'android' && Platform.OS !== 'ios') return null;
    if (!(await Notifications.getPermissionsAsync()).granted) return null;
    await ensureSocialChannel();
    return (await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined)).data;
  },
  // 204: no words to read.
  send: async (deviceId, token, signal) => void (await api(PUSH_TOKEN_PATH, z.null(), { ...json('POST', { deviceId, token }), signal })),
  onChance: (fn) => {
    const net = onReconnect(fn);
    const allowed = onNotificationsAllowed(fn);
    // Back from Android's settings, where notifications may have been turned on.
    const front = AppState.addEventListener('change', (s) => s === 'active' && fn());
    return () => {
      net();
      allowed();
      front.remove();
    };
  },
  log: (e) => console.warn("[push] this phone isn't registered for friends' notifications yet", e),
});

beforeSignOut(friendPushes.forget);

/** Asks for notifications, once, when they start to matter; allowed, the token goes straight away (`onChance`). */
export const askForFriendPushes = async (): Promise<void> => void (await askForNotifications());
