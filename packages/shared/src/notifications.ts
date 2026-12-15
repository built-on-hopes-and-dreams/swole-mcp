import { z } from 'zod';

/**
 * Where a tapped notification takes you, and the Android channels notifications go out on
 * (ADR 0025). One registry for every kind, so a later feature (friends) adds a route and a
 * channel here instead of its own tap handling.
 */

/** Android channels. Users can mute each one separately in system settings. */
export const NOTIFICATION_CHANNELS = {
  /** The ongoing notification while a workout runs (silent, low importance). */
  workout: { id: 'workout', name: 'Workout in progress', importance: 'low' },
  /** Rest over, when the app isn't on screen (heads-up; the app's own beep is the sound). */
  timer: { id: 'timer', name: 'Rest timer', importance: 'high' },
  /** Routine workout reminders. */
  reminders: { id: 'reminders', name: 'Workout reminders', importance: 'default' },
  /** Reserved for friends: requests, cheers. */
  social: { id: 'social', name: 'Friends', importance: 'default' },
} as const;
export type NotificationChannelId = keyof typeof NOTIFICATION_CHANNELS;

export const notificationRouteSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('active-workout') }),
  z.object({ kind: z.literal('routine'), id: z.uuid() }),
  z.object({ kind: z.literal('home') }),
  // Friends (ADR 0029).
  z.object({ kind: z.literal('profile'), username: z.string().regex(/^[a-z][a-z0-9_]{2,19}$/) }),
  z.object({ kind: z.literal('requests') }),
  z.object({ kind: z.literal('item'), key: z.string().regex(/^(share|workout)\.[0-9a-f-]{36}\.[0-9a-f-]{36}$/) }),
  z.object({ kind: z.literal('notifications') }),
]);
export type NotificationRoute = z.infer<typeof notificationRouteSchema>;

/** The deep-link path a native notification opens: swole://notification/<…>. */
export const NOTIFICATION_PATH_PREFIX = 'notification/';

export function notificationPath(r: NotificationRoute): string {
  switch (r.kind) {
    case 'active-workout':
      return `${NOTIFICATION_PATH_PREFIX}active-workout`;
    case 'routine':
      return `${NOTIFICATION_PATH_PREFIX}routine/${r.id}`;
    case 'home':
      return `${NOTIFICATION_PATH_PREFIX}home`;
    case 'profile':
      return `${NOTIFICATION_PATH_PREFIX}profile/${r.username}`;
    case 'requests':
      return `${NOTIFICATION_PATH_PREFIX}requests`;
    case 'item':
      return `${NOTIFICATION_PATH_PREFIX}item/${r.key}`;
    case 'notifications':
      return `${NOTIFICATION_PATH_PREFIX}notifications`;
  }
}

/**
 * The route in a notification's deep link (`swole://notification/routine/<id>`, or the path alone,
 * with or without a leading slash). Null when it isn't a notification link; an unknown or broken
 * one goes home, so a tap always opens the app somewhere sensible.
 */
export function parseNotificationPath(raw: string): NotificationRoute | null {
  const path = raw.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/^\/+/, '').split(/[?#]/)[0]!;
  if (!path.startsWith(NOTIFICATION_PATH_PREFIX)) return null;
  const [kind, id] = path.slice(NOTIFICATION_PATH_PREFIX.length).split('/');
  const arg = kind === 'routine' ? { id } : kind === 'profile' ? { username: id } : kind === 'item' ? { key: id } : {};
  const r = notificationRouteSchema.safeParse({ kind, ...arg });
  return r.success ? r.data : { kind: 'home' };
}
