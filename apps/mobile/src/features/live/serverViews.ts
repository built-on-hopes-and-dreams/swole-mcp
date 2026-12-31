import type { QueryClient, QueryFilters } from '@tanstack/react-query';
import { parseItemKey } from '@swole/shared';
import { agentsQueryKey } from '../agents/keys';
import { socialKeys } from '../social/keys';

/** The roots whose changes your own posts show (a post follows its workout, design decision 2). */
const POSTED: ReadonlySet<string> = new Set(['workouts', 'shares', 'workout_media']);

/**
 * Screens built from server reads, not from the phone's own copy, follow the user's data live
 * (ADR 0030): connected agents and their change log, your own posts (feed, profiles, a post), and
 * whether you are a minor (the server's rule reads your profile's birth date).
 * `changed` is called for every version a pull stores (an agent's edit, another phone, an undo) and
 * every change a push gets taken, so a page reads again only once the server has the new version.
 * Calls in one go (a pulled page, a pushed batch) read once. Pages still mounted read again; the
 * rest are marked old for their next open. A read already running is started over, since it may
 * have begun before the change. A first pull's old versions read nothing (UserScope).
 */
export function createServerViews(qc: QueryClient, userId: string): {
  changed: (root: string) => void;
  /** Something between you and others changed on the server (`social`): a request, a friendship, what a friend did. */
  people: () => void;
  /** Hints may have been missed (the app came to the front, the channel joined): what waits for your answer is asked for again, however lately it was read. */
  waiting: () => void;
} {
  const pending = new Set<string>();
  const flush = () => {
    const kinds = [...pending];
    pending.clear();
    // While the user's own change to an agent is on its way, its answer settles the list.
    if (qc.isMutating({ mutationKey: agentsQueryKey }) === 0) void again({ queryKey: agentsQueryKey });
    if (kinds.includes('profiles')) void again({ queryKey: socialKeys.me, exact: true });
    if (!kinds.some((e) => POSTED.has(e))) return;
    // Profiles (yours, and others' comparisons with you) and the feed may hold your posts, and this week's board counts them; of single
    // posts, only your own (with their comments and cheers).
    for (const queryKey of [socialKeys.feed, ['social', 'profile'], ['social', 'leaderboard']]) void again({ queryKey });
    void again({ queryKey: ['social', 'item'], predicate: (q) => typeof q.queryKey[2] === 'string' && parseItemKey(q.queryKey[2])?.ownerId === userId });
  };
  // Cancelled first: a read still loading for the first time would otherwise be kept, and it may
  // have begun before the change.
  const again = async (filters: QueryFilters) => {
    await qc.cancelQueries(filters);
    await qc.invalidateQueries(filters);
  };
  return {
    changed(root) {
      if (pending.size === 0) queueMicrotask(flush);
      pending.add(root);
    },
    people: () => void again({ queryKey: socialKeys.all, predicate: (q) => q.queryKey[1] !== 'me' && q.queryKey[1] !== 'admin' }),
    waiting: () => void Promise.all([again({ queryKey: socialKeys.requests }), again({ queryKey: socialKeys.notifications })]),
  };
}
