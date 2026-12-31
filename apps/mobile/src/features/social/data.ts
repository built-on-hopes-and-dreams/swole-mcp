import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { z } from 'zod';
import {
  achievementsResponseSchema,
  adminReportsResponseSchema,
  blocksResponseSchema,
  commentsResponseSchema,
  compareResponseSchema,
  copySourceSchema,
  feedItemSchema,
  feedPageSchema,
  friendsResponseSchema,
  muteResponseSchema,
  leaderboardResponseSchema,
  myPrivacyResponseSchema,
  notificationsResponseSchema,
  profileViewSchema,
  recordsResponseSchema,
  requestsResponseSchema,
  searchResponseSchema,
  weekStart,
  SOCIAL_LIMITS,
  cheerersResponseSchema,
  type FeedItem,
  type LeaderboardBy,
  type Relationship,
  type ViewAs,
  type FeedPage,
  type MyPrivacyResponse,
  type PrivacyPatch,
  type ReportRequest,
  type RequestsResponse,
} from '@swole/shared';
import { api, json } from '../../api/client';
import { useLocal } from '../../data/hooks';
import { answered } from '../../lib/answered';
import { useUserScope } from '../../user/UserScope';
import { socialKeys } from './keys';
import { waitingCount } from './present';
import { whyFailed } from '../../ui/notice/notSaved';

/**
 * Friends and sharing on the server (ADR 0029). Everything here is someone else's data or the
 * user's relations with them, so it lives behind the API, cached per user so screens draw at once
 * (ADR 0003) and refresh on open. The user's own posts are local-first (shares.ts).
 */
const k = socialKeys;
export { socialKeys };

const ok = z.object({ result: z.string() }).loose();
const enc = encodeURIComponent;
const tzOffset = () => -new Date().getTimezoneOffset();

const fresh = { refetchOnMount: 'always' as const };
/** `?as=` for an S7 preview, joined to a path's own query. */
const asQuery = (path: string, as: ViewAs | null | undefined) => (as ? `${path}${path.includes('?') ? '&' : '?'}as=${as}` : path);

/** Pull-down refresh: refetch the social data on screen. */
export function useSocialRefresh() {
  const qc = useQueryClient();
  return () => qc.refetchQueries({ queryKey: k.all, type: 'active' });
}

// ── me ─────────────────────────────────────────────────────────────────────────

/**
 * The user's privacy settings and bio, from their rows on the phone (live: another phone's change
 * shows at once), and whether they are a minor: under-18 accounts stay private (S5). Who is a minor
 * is the server's one rule (app.is_minor_on, asked by GET /v1/social/me), never worked out here; it
 * is read again whenever the server stores a new version of the profile (serverViews).
 */
export function usePrivacy(): { data: MyPrivacyResponse | undefined; error: string | null } {
  const { engine } = useUserScope();
  const minor = useMinor();
  const minorError = minor.data === undefined && minor.error ? whyFailed(minor.error) : null;
  return useLocal(
    engine,
    ['privacy_settings', 'privacy_audiences', 'notification_preferences', '_status'],
    () => {
      const p = engine.aggregate('privacy', {})?.value;
      if (!p) {
        // Not on the phone yet: still syncing, or the sync failed (shown as the old load error).
        const s = engine.status();
        return { data: undefined, error: s.snapshotting || !s.fault ? null : whyFailed({ status: s.fault === 'silent' ? 0 : 500 }) };
      }
      if (minor.data === undefined) return { data: undefined, error: minorError };
      const { bio, ...settings } = p;
      return { data: { settings, bio, minor: minor.data }, error: null };
    },
    [minor.data, minorError],
  );
}

/** Whether the user is a minor, as the server's rule answers it (cached per user, so it draws at once). */
const useMinor = () =>
  useQuery({
    queryKey: k.me,
    queryFn: () => api('/v1/social/me', myPrivacyResponseSchema),
    select: (d) => d.minor,
  });

/** Saves one change at a time (update_privacy), shown at once. */
export function useSavePrivacy() {
  const { engine } = useUserScope();
  return useMutation({
    mutationKey: ['social', 'me', 'save'],
    meta: { said: true },
    scope: { id: 'social-me' },
    mutationFn: (patch: PrivacyPatch) => engine.run('update_privacy', patch),
  });
}

// ── people ─────────────────────────────────────────────────────────────────────

export const useSearch = (q: string) =>
  useQuery({
    queryKey: k.search(q.trim().toLowerCase()),
    queryFn: () => api(`/v1/social/search?q=${enc(q.trim())}`, searchResponseSchema),
    enabled: q.trim().length >= SOCIAL_LIMITS.searchMinChars,
    select: (d) => d.users,
    staleTime: 10_000,
  });

export const useProfileView = (username: string, as: ViewAs | null = null) =>
  useQuery({
    queryKey: k.profile(username, as),
    queryFn: () => api(asQuery(`/v1/social/users/${enc(username)}?tz=${tzOffset()}`, as), profileViewSchema),
    ...fresh,
  });

const feedPages = (queryKey: QueryKey, path: string, enabled = true) =>
  ({
    queryKey,
    enabled,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }: { pageParam: string | null }) => api(pageParam ? `${path}?cursor=${enc(pageParam)}` : path, feedPageSchema),
    getNextPageParam: (last: FeedPage) => last.cursor,
    refetchOnMount: 'always' as const,
  }) as const;

export const useFeed = () => useInfiniteQuery(feedPages(k.feed, '/v1/social/feed'));
export const useProfileItems = (username: string, enabled: boolean, as: ViewAs | null = null) =>
  useInfiniteQuery({
    ...feedPages(k.items(username, as), `/v1/social/users/${enc(username)}/items`, enabled),
    queryFn: ({ pageParam }: { pageParam: string | null }) =>
      api(asQuery(pageParam ? `/v1/social/users/${enc(username)}/items?cursor=${enc(pageParam)}` : `/v1/social/users/${enc(username)}/items`, as), feedPageSchema),
  });

export const useProfileRecords = (username: string, enabled: boolean, as: ViewAs | null = null) =>
  useQuery({ queryKey: k.records(username, as), enabled, queryFn: () => api(asQuery(`/v1/social/users/${enc(username)}/records`, as), recordsResponseSchema), select: (d) => d.records, ...fresh });
export const useProfileAchievements = (username: string, enabled: boolean, as: ViewAs | null = null) =>
  useQuery({
    queryKey: k.achievements(username, as),
    enabled,
    queryFn: () => api(asQuery(`/v1/social/users/${enc(username)}/achievements`, as), achievementsResponseSchema),
    select: (d) => d.achievements,
    ...fresh,
  });
export const useFriendsOf = (username: string, enabled: boolean, as: ViewAs | null = null) =>
  useQuery({ queryKey: k.friendsOf(username, as), enabled, queryFn: () => api(asQuery(`/v1/social/users/${enc(username)}/friends`, as), friendsResponseSchema), select: (d) => d.friends, ...fresh });
export const useCompare = (username: string, exerciseId: string) =>
  useQuery({ queryKey: k.compare(username, exerciseId), queryFn: () => api(`/v1/social/users/${enc(username)}/compare/${enc(exerciseId)}`, compareResponseSchema), ...fresh });

export const useRequests = () => useQuery({ queryKey: k.requests, queryFn: () => api('/v1/social/requests', requestsResponseSchema), ...fresh, refetchInterval: 120_000 });
export const useFriends = () => useQuery({ queryKey: k.friends, queryFn: () => api('/v1/social/friends', friendsResponseSchema), select: (d) => d.friends, ...fresh });
export const useBlocks = () => useQuery({ queryKey: k.blocks, queryFn: () => api('/v1/social/blocks', blocksResponseSchema), select: (d) => d.blocked, ...fresh });

/**
 * Sets one person's relationship on every cached card (search, profiles, lists, posts), so a
 * button shows its new state at once (design: an optimistic button). Walks the cached data
 * rather than knowing each list's shape.
 */
function setRelationEverywhere(data: unknown, userId: string, relationship: Relationship, requestId?: string | null): unknown {
  if (Array.isArray(data)) return data.map((x) => setRelationEverywhere(x, userId, relationship, requestId));
  if (!data || typeof data !== 'object') return data;
  const o = data as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(o)) out[key] = setRelationEverywhere(v, userId, relationship, requestId);
  if (o.id === userId && 'relationship' in o) {
    out.relationship = relationship;
    if (requestId !== undefined) out.requestId = requestId;
    else if (relationship === 'friends' || relationship === 'none') out.requestId = null;
  }
  return out;
}

/** Where you stand with one person now, from the first cached card of them. */
function relationOf(data: unknown, userId: string): { relationship: Relationship; requestId: string | null } | null {
  if (!data || typeof data !== 'object') return null;
  const o = data as { id?: unknown; relationship?: Relationship; requestId?: string | null };
  if (o.id === userId && o.relationship) return { relationship: o.relationship, requestId: o.requestId ?? null };
  for (const v of Object.values(o)) {
    const found = relationOf(v, userId);
    if (found) return found;
  }
  return null;
}

interface Standing {
  userId: string;
  relationship: Relationship;
}
/** A server that sleeps takes about a minute to wake. */
const RELATION_MS = 90_000;

/** Takes an answered or cancelled request out of the lists, before they are read again: a second tap would find nothing to answer. */
const settleRequest = (qc: QueryClient, id: string) =>
  qc.setQueryData<RequestsResponse>(k.requests, (d) => d && { incoming: d.incoming.filter((x) => x.id !== id), sent: d.sent.filter((x) => x.id !== id) });

/**
 * Every relationship change touches the same few lists (a profile, search, requests, friends, the
 * feed), so they share one mutation: it shows the new relationship at once, then refreshes them
 * all instead of each patching its own. One that fails puts that person back as they were, with no need of the server. These need a connection (they depend on the other
 * person's state), so they never queue offline: the buttons say so instead (useOnline).
 * A request is the exception: it reads as sent once the server has it (`landed`), not before.
 */
function useRelation<V, R>(name: string, call: (v: V, signal: AbortSignal) => Promise<R>, optimistic?: (v: V) => Standing | null, landed?: (v: V, r: R) => Standing | null, /** Its form says a failure itself. */ said = false, /** The request it answers or takes back. */ request?: (v: V) => string) {
  const qc = useQueryClient();
  const cards = { queryKey: k.all, predicate: (q: { queryKey: QueryKey }) => q.queryKey[1] !== 'me' };
  const show = (s: Standing & { requestId?: string | null }) => qc.setQueriesData(cards, (d: unknown) => setRelationEverywhere(d, s.userId, s.relationship, s.requestId));
  return useMutation({
    mutationKey: ['social', 'relation', name],
    meta: { said },
    scope: { id: 'social-relation' },
    networkMode: 'always',
    mutationFn: (v: V) => answered(RELATION_MS, (signal) => call(v, signal)),
    onMutate: (v) => {
      const next = optimistic?.(v);
      if (!next) return undefined;
      const was = relationOf(qc.getQueriesData(cards), next.userId);
      show(next);
      return was && { userId: next.userId, ...was };
    },
    onError: (_e, _v, was) => void (was && show(was)),
    onSuccess: (r, v) => {
      const now = landed?.(v, r);
      if (now) show(now);
      if (request) settleRequest(qc, request(v));
    },
    // Not waited for: the change is over once the server answered or could not be reached, however long the lists then take.
    onSettled: () => void qc.invalidateQueries({ queryKey: k.all, predicate: (q) => q.queryKey[1] !== 'me' && q.queryKey[1] !== 'admin' }),
  });
}

export const useSendRequest = () =>
  useRelation(
    'request',
    ({ username }: { username: string; userId: string }, signal) => api('/v1/social/requests', ok, { ...json('POST', { username }), signal }),
    undefined,
    (v, r) => ({ userId: v.userId, relationship: r.result === 'accepted' || r.result === 'already_friends' ? 'friends' : 'requested' }),
  );
export const useAnswerRequest = () =>
  useRelation(
    'answer',
    ({ id, accept }: { id: string; accept: boolean; userId?: string }) => api(`/v1/social/requests/${enc(id)}/${accept ? 'accept' : 'decline'}`, ok, { method: 'POST' }),
    (v) => (v.userId ? { userId: v.userId, relationship: v.accept ? 'friends' : 'none' } : null),
    undefined,
    false,
    (v) => v.id,
  );
export const useCancelRequest = () =>
  useRelation(
    'cancel',
    ({ id }: { id: string; userId?: string }) => api(`/v1/social/requests/${enc(id)}`, ok, { method: 'DELETE' }),
    (v) => (v.userId ? { userId: v.userId, relationship: 'none' } : null),
    undefined,
    false,
    (v) => v.id,
  );
export const useRemoveFriend = () =>
  useRelation('remove', (id: string) => api(`/v1/social/friends/${enc(id)}`, ok, { method: 'DELETE' }), (id) => ({ userId: id, relationship: 'none' }));
export const useMuteFriend = () => useRelation('mute', ({ id, muted }: { id: string; muted: boolean }) => api(`/v1/social/friends/${enc(id)}/mute`, muteResponseSchema, json('PUT', { muted })));
export const useBlock = () => useRelation('block', (id: string) => api(`/v1/social/blocks/${enc(id)}`, ok, { method: 'PUT' }));
export const useUnblock = () => useRelation('unblock', (id: string) => api(`/v1/social/blocks/${enc(id)}`, ok, { method: 'DELETE' }));
export const useReport = () => useRelation('report', (r: ReportRequest) => api('/v1/social/reports', ok, json('POST', r)), undefined, undefined, true);

// ── posts ──────────────────────────────────────────────────────────────────────

export const useItem = (key: string) => {
  const qc = useQueryClient();
  return useQuery({
    queryKey: k.item(key),
    queryFn: () => api(`/v1/social/items/${enc(key)}`, feedItemSchema),
    // Drawn at once from the feed or a profile when it was there.
    initialData: () => findCachedItem(qc.getQueriesData<{ pages: FeedPage[] }>({ queryKey: k.all }), key),
    initialDataUpdatedAt: 0,
  });
};

function findCachedItem(entries: [QueryKey, { pages: FeedPage[] } | undefined][], key: string): FeedItem | undefined {
  for (const [, data] of entries) for (const p of data?.pages ?? []) for (const i of p.items ?? []) if (i.key === key) return i;
  return undefined;
}

/** Edits an item wherever it is cached: the feed, profiles, its own page. */
function useEditItem() {
  const qc = useQueryClient();
  return (key: string, edit: (i: FeedItem) => FeedItem) => {
    qc.setQueriesData<{ pages: FeedPage[] } | FeedItem>({ queryKey: k.all }, (data) => {
      if (!data) return data;
      if ('pages' in data && Array.isArray(data.pages))
        return { ...data, pages: data.pages.map((p) => ({ ...p, items: p.items.map((i) => (i.key === key ? edit(i) : i)) })) };
      if ('key' in data && data.key === key) return edit(data);
      return data;
    });
  };
}

export function useCheer() {
  const edit = useEditItem();
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ['social', 'cheer'],
    mutationFn: ({ key, on }: { key: string; on: boolean }) => api(`/v1/social/items/${enc(key)}/cheer`, z.object({ cheered: z.boolean() }), { method: on ? 'PUT' : 'DELETE' }),
    onMutate: ({ key, on }) => edit(key, (i) => (i.cheered === on ? i : { ...i, cheered: on, cheers: Math.max(0, i.cheers + (on ? 1 : -1)) })),
    onError: (_e, { key }) => qc.invalidateQueries({ queryKey: k.item(key) }),
  });
}

export const useComments = (key: string) =>
  useQuery({ queryKey: k.comments(key), queryFn: () => api(`/v1/social/items/${enc(key)}/comments`, commentsResponseSchema), select: (d) => d.comments, ...fresh });

/** A change that landed is over once its list shows it. One that failed is over at once: the list may be as far out of reach. */
const readAgain = (qc: QueryClient, queryKey: QueryKey) => (_r: unknown, error: unknown) => {
  const read = qc.invalidateQueries({ queryKey });
  return error ? undefined : read;
};

export function useAddComment(key: string) {
  const qc = useQueryClient();
  const edit = useEditItem();
  return useMutation({
    mutationKey: ['social', 'comment', key],
    meta: { said: true },
    mutationFn: (body: string) => api(`/v1/social/items/${enc(key)}/comments`, z.object({ id: z.string() }), json('POST', { body })),
    onSuccess: () => edit(key, (i) => ({ ...i, comments: i.comments + 1 })),
    onSettled: readAgain(qc, k.comments(key)),
  });
}

export function useDeleteComment(key: string) {
  const qc = useQueryClient();
  const edit = useEditItem();
  return useMutation({
    mutationKey: ['social', 'uncomment', key],
    mutationFn: (id: string) => api(`/v1/social/comments/${enc(id)}`, ok, { method: 'DELETE' }),
    onSuccess: () => edit(key, (i) => ({ ...i, comments: Math.max(0, i.comments - 1) })),
    onSettled: readAgain(qc, k.comments(key)),
  });
}

export const useCheerers = (key: string) =>
  useQuery({ queryKey: k.cheerers(key), queryFn: () => api(`/v1/social/items/${enc(key)}/cheers`, cheerersResponseSchema), select: (d) => d.users, ...fresh });

/** The owner takes someone's cheer off their own post. */
export function useRemoveCheer(key: string) {
  const qc = useQueryClient();
  const edit = useEditItem();
  return useMutation({
    mutationKey: ['social', 'uncheer', key],
    mutationFn: (userId: string) => api(`/v1/social/items/${enc(key)}/cheers/${enc(userId)}`, ok, { method: 'DELETE' }),
    onSuccess: () => edit(key, (i) => ({ ...i, cheers: Math.max(0, i.cheers - 1) })),
    onSettled: readAgain(qc, k.cheerers(key)),
  });
}

/** S9: what a friend's workout copies as (fetched when the user asks to copy). */
export const fetchCopySource = (key: string) => api(`/v1/social/items/${enc(key)}/copy`, copySourceSchema);

export function useAnswerTag() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ['social', 'tag'],
    mutationFn: ({ id, accept }: { id: string; accept: boolean }) => api(`/v1/social/tags/${enc(id)}`, ok, json('POST', { accept })),
    onSettled: readAgain(qc, k.notifications),
  });
}

// ── notifications, leaderboard, admin ──────────────────────────────────────────

export const useNotifications = () =>
  useQuery({ queryKey: k.notifications, queryFn: () => api('/v1/social/notifications', notificationsResponseSchema), ...fresh, refetchInterval: 120_000 });

/** What waits for you on the activity page, for the heart and the Network tab: one number in both. */
export const useSocialWaiting = () => waitingCount(useNotifications().data, useRequests().data);

export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ['social', 'read'],
    // Not a change the user made.
    meta: { said: true },
    mutationFn: (ids?: string[]) => api('/v1/social/notifications/read', ok, json('POST', ids ? { ids } : {})),
    onSettled: readAgain(qc, k.notifications),
  });
}

export const useLeaderboard = (by: LeaderboardBy) =>
  useQuery({
    queryKey: k.leaderboard(by),
    queryFn: () => api(`/v1/social/leaderboard?tz=${tzOffset()}&by=${by}`, leaderboardResponseSchema),
    // A board kept from another week is not this week's.
    select: (d) => (Date.parse(d.weekStart) === weekStart(new Date(), tzOffset()).getTime() ? d : undefined),
    ...fresh,
  });

export const useAdminReports = (status: string) =>
  useQuery({ queryKey: k.adminReports(status), queryFn: () => api(`/v1/admin/reports?status=${enc(status)}`, adminReportsResponseSchema), select: (d) => d.reports, retry: false });

export function useSetReportStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ['social', 'admin', 'report'],
    mutationFn: ({ id, status }: { id: string; status: string }) => api(`/v1/admin/reports/${enc(id)}`, ok, json('PATCH', { status })),
    onSettled: readAgain(qc, ['social', 'admin']),
  });
}
