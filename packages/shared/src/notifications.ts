import { z } from 'zod';
import { LIFESTYLE_REMINDER_KINDS } from './lifestyle-reminders.ts';
import { USERNAME_PATTERN } from './profile.ts';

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
  /** Lifestyle reminders (X-11): weigh-in, meal logging, check-in, daily stack. */
  lifestyle: { id: 'lifestyle', name: 'Lifestyle reminders', importance: 'default' },
  /** A new version of the app to install (ADR 0085). */
  updates: { id: 'updates', name: 'App updates', importance: 'default' },
  /** Reserved for friends: requests, cheers. */
  social: { id: 'social', name: 'Friends', importance: 'default' },
} as const;
export type NotificationChannelId = keyof typeof NOTIFICATION_CHANNELS;

export const notificationRouteSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('active-workout') }),
  z.object({ kind: z.literal('routine'), id: z.uuid() }),
  z.object({ kind: z.literal('home') }),
  z.object({ kind: z.literal('updates') }),
  // Friends (ADR 0029).
  z.object({ kind: z.literal('profile'), username: z.string().regex(USERNAME_PATTERN) }),
  z.object({ kind: z.literal('item'), key: z.string().regex(/^(share|workout)\.[0-9a-f-]{36}\.[0-9a-f-]{36}$/) }),
  z.object({ kind: z.literal('activity') }),
  // Lifestyle reminders (X-11): the screen that does what the reminder asks.
  z.object({ kind: z.literal('lifestyle'), reminder: z.enum(LIFESTYLE_REMINDER_KINDS) }),
]);
export type NotificationRoute = z.infer<typeof notificationRouteSchema>;

/** The deep-link path a native notification opens: swole://notification/<…>. */
export const NOTIFICATION_PATH_PREFIX = 'notification/';

/** The one argument each route carries in its path, after the kind (none: the kind alone). */
const ROUTE_ARG = {
  'active-workout': null,
  routine: 'id',
  home: null,
  updates: null,
  profile: 'username',
  item: 'key',
  activity: null,
  lifestyle: 'reminder',
} as const satisfies { [K in NotificationRoute['kind']]: Exclude<keyof Extract<NotificationRoute, { kind: K }>, 'kind'> | null };

export function notificationPath(r: NotificationRoute): string {
  const arg = ROUTE_ARG[r.kind];
  return `${NOTIFICATION_PATH_PREFIX}${r.kind}${arg ? `/${(r as Record<string, string>)[arg]}` : ''}`;
}

/**
 * The route in a notification's deep link (`swole://notification/routine/<id>`, or the path alone,
 * with or without a leading slash). Null when it isn't a notification link; an unknown or broken
 * one goes home, so a tap always opens the app somewhere sensible.
 */
export function parseNotificationPath(raw: string): NotificationRoute | null {
  const path = raw.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/^\/+/, '').split(/[?#]/)[0]!;
  if (!path.startsWith(NOTIFICATION_PATH_PREFIX)) return null;
  const [kind = '', value] = path.slice(NOTIFICATION_PATH_PREFIX.length).split('/');
  const arg = Object.hasOwn(ROUTE_ARG, kind) ? ROUTE_ARG[kind as NotificationRoute['kind']] : null;
  const r = notificationRouteSchema.safeParse({ kind, ...(arg ? { [arg]: value } : {}) });
  return r.success ? r.data : { kind: 'home' };
}
