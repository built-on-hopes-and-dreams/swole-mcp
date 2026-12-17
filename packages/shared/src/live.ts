/**
 * Live signals (ADR 0030). The server tells a signed-in user's open apps, over one private
 * Realtime Broadcast topic per user, that something of theirs changed. A signal is only a hint:
 * it carries no data, and the app fetches what changed through its usual path. A missed signal
 * costs nothing, because the app also catches up on foreground and on every reconnect.
 *
 * Add a feature by naming its event here and sending it with `public.live_signal(user_id,
 * '<event>', payload)`, from the database or from the API (CommandStore.signal).
 */
import { z } from 'zod';
import { syncEntitySchema } from './sync.ts';

/** The private topic of one user: only that user's own app may join it (realtime.messages policy). */
export const liveTopic = (userId: string) => `user:${userId}`;

export const LIVE_EVENTS = {
  /** The user's synced records changed on the server (any writer): pull them. */
  sync: z.object({ seq: z.number().int().nonnegative() }),
  /**
   * An agent is about to change these documents (sent by the API just before its commit). `by` is
   * the name the commit stores with each version (SyncRecord.by); `base` is each document's version
   * before the change, null for a new one. An open editor or viewer shows "<by> is editing" until
   * the change lands.
   */
  editing: z.object({
    by: z.string().min(1),
    docs: z.array(z.object({ entity: syncEntitySchema, id: z.string().min(1), base: z.string().nullable() })).min(1),
  }),
  /** Reserved for the friends feed and notifications (ADR 0029). Not sent yet. */
  social: z.looseObject({}),
} as const;

export type LiveEvent = keyof typeof LIVE_EVENTS;
export type LivePayload<E extends LiveEvent> = z.infer<(typeof LIVE_EVENTS)[E]>;

/**
 * The name the app gives an agent that registered without one (the agents page and every "is
 * editing" / "edited" line). command_commit writes the same words into `sync_by` (ADR 0030).
 */
export const UNNAMED_AGENT = 'Unnamed agent';
