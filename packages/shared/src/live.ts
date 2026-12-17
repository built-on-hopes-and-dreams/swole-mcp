/**
 * Live signals (ADR 0030). The server tells a signed-in user's open apps, over one private
 * Realtime Broadcast topic per user, that something of theirs changed. A signal is only a hint:
 * it carries no data, and the app fetches what changed through its usual path. A missed signal
 * costs nothing, because the app also catches up on foreground and on every reconnect.
 *
 * Add a feature by naming its event here and sending it from the database with
 * `public.live_signal(user_id, '<event>', payload)`.
 */
import { z } from 'zod';

/** The private topic of one user: only that user's own app may join it (realtime.messages policy). */
export const liveTopic = (userId: string) => `user:${userId}`;

export const LIVE_EVENTS = {
  /** The user's synced records changed on the server (any writer): pull them. */
  sync: z.object({ seq: z.number().int().nonnegative() }),
  /** Reserved for the friends feed and notifications (ADR 0029). Not sent yet. */
  social: z.looseObject({}),
} as const;

export type LiveEvent = keyof typeof LIVE_EVENTS;
export type LivePayload<E extends LiveEvent> = z.infer<(typeof LIVE_EVENTS)[E]>;
