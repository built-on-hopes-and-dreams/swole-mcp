/**
 * Live signals (ADR 0030). The server tells a signed-in user's open apps, over one private
 * Realtime Broadcast topic per user, that something of theirs changed. A signal is only a hint:
 * it carries no data, and the app fetches what changed through its usual path. A missed signal
 * costs nothing, because the app also catches up on foreground and on every reconnect.
 *
 * Add a feature by naming its event here and sending it with `app.live_signal(user_id, '<event>',
 * payload)` from the database (sync.next_seq sends `sync` once per change; sync.signal_editing sends
 * the agent hint; app.social_signal, a trigger, sends `social`).
 */
import { z } from 'zod';

/** The private topic of one user: only that user's own app may join it (realtime.messages policy). */
export const liveTopic = (userId: string) => `user:${userId}`;

export const LIVE_EVENTS = {
  /**
   * The user's rows changed on the server (any writer): pull when `seq` is past your cursor. `clientId`
   * is the sync client whose push made it (null for agents and jobs): that phone pulls after its push anyway.
   */
  sync: z.object({ seq: z.number().int().nonnegative(), clientId: z.uuid().nullable() }),
  /**
   * An agent is about to change these aggregates (sent by the API just before its commit). `by` is
   * the name the change log stores (a pull row's `by.name`); `base` is each root's version before the
   * change, null for a new one. An open editor or viewer shows "<by> is editing" until the change lands.
   */
  editing: z.object({
    by: z.string().min(1),
    docs: z.array(z.object({ entity: z.string().min(1), id: z.string().min(1), base: z.string().nullable() })).min(1),
  }),
  /** Something between this person and others changed: a friend request, a friendship, what a friend did (ADR 0105). Says no more: a decline is silent. */
  social: z.looseObject({}),
} as const;

export type LiveEvent = keyof typeof LIVE_EVENTS;
export type LivePayload<E extends LiveEvent> = z.infer<(typeof LIVE_EVENTS)[E]>;

/**
 * The name the app gives an agent that registered without one (the agents page and every "is
 * editing" / "edited" line). The runner writes the same words as the change set's actor name.
 */
export const UNNAMED_AGENT = 'Unnamed agent';
