import { NOTIFICATION_CHANNELS, notificationPath, type NotificationRoute, type SocialNotificationKind } from '@swole/shared';
import type { SocialStore } from './store.js';

/** A notification the database handed out for pushing (social_claim_pushes). */
export interface PushClaim {
  id: string;
  kind: SocialNotificationKind;
  item: string | null;
  actor: { username: string; displayName: string | null } | null;
  tokens: string[];
}

export interface PushMessage {
  to: string;
  title: string;
  body: string;
  channelId: string;
  /** The app's notification path (swole://notification/…), read as `data.path` like the reminders. */
  data: { path: string };
}

const ACTION: Record<SocialNotificationKind, string> = {
  friend_request: 'sent you a friend request',
  friend_accept: 'accepted your friend request',
  cheer: 'cheered your workout',
  comment: 'commented on your workout',
  friend_record: 'set a new personal record',
  tag: 'tagged you in a workout',
  tag_accept: 'accepted your workout tag',
};

function routeOf(c: PushClaim): NotificationRoute {
  switch (c.kind) {
    case 'friend_request':
      return { kind: 'requests' };
    case 'friend_accept':
      return c.actor ? { kind: 'profile', username: c.actor.username } : { kind: 'notifications' };
    case 'tag':
      return { kind: 'notifications' };
    default:
      return c.item ? { kind: 'item', key: c.item } : { kind: 'notifications' };
  }
}

/** One message per device. The text names who did what; nothing from the workout itself. */
export function pushMessages(claims: readonly PushClaim[]): PushMessage[] {
  return claims.flatMap((c) => {
    const who = c.actor?.displayName || c.actor?.username || 'A friend';
    const path = notificationPath(routeOf(c));
    return c.tokens.map((to) => ({ to, title: 'Swole', body: `${who} ${ACTION[c.kind]}`, channelId: NOTIFICATION_CHANNELS.social.id, data: { path } }));
  });
}

export type PushSender = (messages: PushMessage[]) => Promise<{ deadTokens: string[] }>;

/**
 * Sends the pushes of these notifications (a `push` job, which app.social_notify queues with every
 * notification). Throws when the send fails, so the job is retried with backoff and nothing was marked
 * pushed; tokens Expo reports gone are dropped after.
 */
export async function deliverPushes(store: Pick<SocialStore, 'claimPushes' | 'dropPushTokens'>, push: PushSender, ids: string[]): Promise<void> {
  if (!ids.length) return;
  let dead: string[] = [];
  await store.claimPushes(ids, async (claims) => {
    const messages = pushMessages(claims);
    if (messages.length) dead = (await push(messages)).deadTokens;
  });
  await store.dropPushTokens(dead);
}

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

/**
 * Expo's push service (it forwards to FCM on Android with the project's FCM key, which the user
 * uploads to EAS). Tokens Expo reports as DeviceNotRegistered are returned so they are dropped.
 */
export const expoPushSender =
  (fetchImpl: typeof fetch = fetch, accessToken?: string): PushSender =>
  async (messages) => {
    const deadTokens: string[] = [];
    for (let i = 0; i < messages.length; i += 100) {
      const batch = messages.slice(i, i + 100);
      const res = await fetchImpl(EXPO_PUSH_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json', ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}) },
        body: JSON.stringify(batch),
      });
      if (!res.ok) throw new Error(`Expo push failed: ${res.status}`);
      const out = (await res.json()) as { data?: { status: string; details?: { error?: string } }[] };
      out.data?.forEach((t, j) => {
        if (t.status === 'error' && t.details?.error === 'DeviceNotRegistered') deadTokens.push(batch[j]!.to);
      });
    }
    return { deadTokens };
  };
