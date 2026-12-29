import { NOTIFICATION_CHANNELS, notificationPath, type NotificationRoute, type SocialNotificationKind } from '@swole/shared';
import type { SocialStore } from './store.js';

/** A notification whose push is owed (social_due_pushes). */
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
      return { kind: 'activity' };
    case 'friend_accept':
      return c.actor ? { kind: 'profile', username: c.actor.username } : { kind: 'activity' };
    case 'tag':
      return { kind: 'activity' };
    default:
      return c.item ? { kind: 'item', key: c.item } : { kind: 'activity' };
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
 * notification). The pushes owed are read, sent with no database transaction open (the send is an
 * HTTP call that may take seconds), then marked pushed. A failed send throws, so nothing is marked and
 * the job is retried with backoff; tokens Expo reports gone are dropped after. A crash between the
 * send and the mark sends again on the retry: a push is delivered at least once.
 */
export async function deliverPushes(store: Pick<SocialStore, 'duePushes' | 'markPushed' | 'dropPushTokens'>, push: PushSender, ids: string[]): Promise<void> {
  if (!ids.length) return;
  const claims = await store.duePushes(ids);
  const messages = pushMessages(claims);
  const dead = messages.length ? (await push(messages)).deadTokens : [];
  await store.markPushed(claims.map((c) => c.id));
  await store.dropPushTokens(dead);
}

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

/**
 * Expo's push service (it forwards to FCM on Android with the project's FCM key, which the user
 * uploads to EAS). Tokens Expo reports as DeviceNotRegistered are returned so they are dropped. Any other refusal
 * (a missing key, say) is logged by its name: the others in the batch went, so the job is not tried again.
 */
export const expoPushSender =
  (fetchImpl: typeof fetch = fetch, accessToken?: string, log: (m: string) => void = (m) => console.error(m)): PushSender =>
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
        if (t.status !== 'error') return;
        if (t.details?.error === 'DeviceNotRegistered') deadTokens.push(batch[j]!.to);
        else log(`Expo refused a push: ${t.details?.error ?? 'no reason given'}`);
      });
    }
    return { deadTokens };
  };
