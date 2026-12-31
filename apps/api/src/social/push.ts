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

export type PushSender = (messages: PushMessage[]) => Promise<{ deadTokens: string[]; /** Expo's name for each message it took: what Google or Apple then said of it is asked for by this. */ tickets?: string[] }>;
/** Reads what became of messages Expo took, and gives back those with no answer yet. */
export type ReceiptReader = (tickets: readonly string[]) => Promise<string[]>;

/**
 * Sends the pushes of these notifications (a `push` job, which app.social_notify queues with every
 * notification). The pushes owed are read, sent with no database transaction open (the send is an
 * HTTP call that may take seconds), then marked pushed. A failed send throws, so nothing is marked and
 * the job is retried with backoff; tokens Expo reports gone are dropped after. What Expo took gets a job of its own,
 * which reads whether Google or Apple took it too (`readReceipts`). A crash between the
 * send and the mark sends again on the retry: a push is delivered at least once.
 */
export async function deliverPushes(store: Pick<SocialStore, 'duePushes' | 'markPushed' | 'dropPushTokens' | 'askReceiptsLater'>, push: PushSender, ids: string[]): Promise<void> {
  if (!ids.length) return;
  const claims = await store.duePushes(ids);
  const messages = pushMessages(claims);
  const { deadTokens: dead, tickets = [] } = messages.length ? await push(messages) : { deadTokens: [] };
  await store.markPushed(claims.map((c) => c.id));
  await store.dropPushTokens(dead);
  await store.askReceiptsLater(tickets);
}

/** When they are asked for, seconds after the send and after each look: soon, while the server is awake, then as late as Expo advises. After the last, no more. */
export const RECEIPTS_AFTER_S = [30, 300, 1200, 7200] as const;

/** Reads what became of these; those without an answer yet are asked for again later, by a job of their own. A phone that is gone is told by the next send. */
export async function readReceipts(store: Pick<SocialStore, 'askReceiptsLater'>, read: ReceiptReader, tickets: readonly string[], look: number): Promise<void> {
  const waiting = await read(tickets);
  if (look + 1 < RECEIPTS_AFTER_S.length) await store.askReceiptsLater(waiting, look + 1);
}

/** The jobs run one after another: one that never ends would hold up the rest. */
const EXPO_MS = 30_000;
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
    const tickets: string[] = [];
    for (let i = 0; i < messages.length; i += 100) {
      const batch = messages.slice(i, i + 100);
      const res = await fetchImpl(EXPO_PUSH_URL, {
        method: 'POST',
        signal: AbortSignal.timeout(EXPO_MS),
        headers: { 'content-type': 'application/json', accept: 'application/json', ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}) },
        body: JSON.stringify(batch),
      });
      if (!res.ok) throw new Error(`Expo push failed: ${res.status}`);
      const out = (await res.json()) as { data?: { status: string; id?: string; details?: { error?: string } }[] };
      out.data?.forEach((t, j) => {
        if (t.id) tickets.push(t.id);
        if (t.status !== 'error') return;
        if (t.details?.error === 'DeviceNotRegistered') deadTokens.push(batch[j]!.to);
        else log(`Expo refused a push: ${t.details?.error ?? 'no reason given'}`);
      });
    }
    return { deadTokens, tickets };
  };

const EXPO_RECEIPTS_URL = 'https://exp.host/--/api/v2/push/getReceipts';

/**
 * What Google or Apple answered for messages Expo took (https://docs.expo.dev/push-notifications/sending-notifications/):
 * a wrong or missing Firebase key shows only here, minutes after the send. Every answer is logged by its name alone.
 */
export const expoReceipts =
  (fetchImpl: typeof fetch = fetch, accessToken?: string, log: (m: string) => void = (m) => console.error(m)): ReceiptReader =>
  async (tickets) => {
    const res = await fetchImpl(EXPO_RECEIPTS_URL, {
      method: 'POST',
      signal: AbortSignal.timeout(EXPO_MS),
      headers: { 'content-type': 'application/json', accept: 'application/json', ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}) },
      body: JSON.stringify({ ids: tickets }),
    });
    if (!res.ok) throw new Error(`Expo receipts failed: ${res.status}`);
    const { data = {} } = (await res.json()) as { data?: Record<string, { status: string; details?: { error?: string } }> };
    let taken = 0;
    for (const t of tickets) {
      const r = data[t];
      if (r?.status === 'ok') taken++;
      else if (r) log(`A push did not reach the phone's own service: ${r.details?.error ?? 'no reason given'}`);
    }
    if (taken) log(`${taken} ${taken === 1 ? 'push' : 'pushes'} reached the phone's own service`);
    return tickets.filter((t) => !data[t]);
  };
