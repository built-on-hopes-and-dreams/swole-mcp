import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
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
  leaderboardResponseSchema,
  myPrivacyResponseSchema,
  notificationsResponseSchema,
  profileViewSchema,
  recordsResponseSchema,
  requestsResponseSchema,
  searchResponseSchema,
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
} from '@swole/shared';
import { api, json } from '../../api/client';

/**
 * Friends and sharing on the server (ADR 0029). Everything here is someone else's data or the
 * user's relations with them, so it lives behind the API, cached per user so screens draw at once
 * (ADR 0003) and refresh on open. The user's own posts are local-first (shares.ts).
 */
const k = {
  all: ['social'] as const,
  me: ['social', 'me'] as const,
  feed: ['social', 'feed'] as const,
  search: (q: string) => ['social', 'search', q] as const,
  // `as` is the S7 preview of your own profile (null: as yourself).
  profile: (u: string, as: ViewAs | null = null) => ['social', 'profile', u, as] as const,
  items: (u: string, as: ViewAs | null = null) => ['social', 'profile', u, as, 'items'] as const,
  records: (u: string, as: ViewAs | null = null) => ['social', 'profile', u, as, 'records'] as const,
  achievements: (u: string, as: ViewAs | null = null) => ['social', 'profile', u, as, 'achievements'] as const,
  friendsOf: (u: string, as: ViewAs | null = null) => ['social', 'profile', u, as, 'friends'] as const,
  compare: (u: string, ex: string) => ['social', 'profile', u, null, 'compare', ex] as const,
  requests: ['social', 'requests'] as const,
  friends: ['social', 'friends'] as const,
  blocks: ['social', 'blocks'] as const,
  item: (key: string) => ['social', 'item', key] as const,
  comments: (key: string) => ['social', 'item', key, 'comments'] as const,
  cheerers: (key: string) => ['social', 'item', key, 'cheerers'] as const,
  notifications: ['social', 'notifications'] as const,
  leaderboard: (by: LeaderboardBy) => ['social', 'leaderboard', by] as const,
  adminReports: (status: string) => ['social', 'admin', 'reports', status] as const,
};
export const socialKeys = k;

const ok = z.object({ result: z.string() }).loose();
const enc = encodeURIComponent;
const tzOffset = () => -new Date().getTimezoneOffset();

/** A cache restored from an older app is not re-checked by the fetcher: drop what no longer parses. */
const checked =
  <S extends z.ZodType>(schema: S) =>
  (data: unknown): z.infer<S> | undefined =>
    schema.safeParse(data).success ? (data as z.infer<S>) : undefined;

const fresh = { refetchOnMount: 'always' as const };
/** `?as=` for an S7 preview, joined to a path's own query. */
const asQuery = (path: string, as: ViewAs | null | undefined) => (as ? `${path}${path.includes('?') ? '&' : '?'}as=${as}` : path);

/** Pull-down refresh: refetch the social data on screen. */
export function useSocialRefresh() {
  const qc = useQueryClient();
  return () => qc.refetchQueries({ queryKey: k.all, type: 'active' });
}

// ── me ─────────────────────────────────────────────────────────────────────────

export const usePrivacy = () => useQuery({ queryKey: k.me, queryFn: () => api('/v1/social/me', myPrivacyResponseSchema), select: checked(myPrivacyResponseSchema), ...fresh });

/** Saves one change at a time, shown at once; the server's answer replaces it. */
export function useSavePrivacy() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ['social', 'me', 'save'],
    scope: { id: 'social-me' },
    mutationFn: (patch: PrivacyPatch) => api('/v1/social/me', myPrivacyResponseSchema, json('PATCH', patch)),
    onMutate: async (patch) => {
      await qc.cancelQueries({ queryKey: k.me });
      const previous = qc.getQueryData<MyPrivacyResponse>(k.me);
      if (previous) {
        const { bio, audiences, notify, ...rest } = patch;
        qc.setQueryData<MyPrivacyResponse>(k.me, {
          ...previous,
          bio: bio ?? previous.bio,
          settings: {
            ...previous.settings,
            ...rest,
            audiences: { ...previous.settings.audiences, ...audiences },
            notify: { ...previous.settings.notify, ...notify },
          },
        });
      }
      return { previous };
    },
    onError: (_e, _v, ctx) => ctx?.previous && qc.setQueryData(k.me, ctx.previous),
    onSuccess: (data) => qc.setQueryData(k.me, data),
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
    select: checked(profileViewSchema),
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

export const useRequests = () => useQuery({ queryKey: k.requests, queryFn: () => api('/v1/social/requests', requestsResponseSchema), select: checked(requestsResponseSchema), ...fresh });
export const useFriends = () => useQuery({ queryKey: k.friends, queryFn: () => api('/v1/social/friends', friendsResponseSchema), select: (d) => d.friends, ...fresh });
export const useBlocks = () => useQuery({ queryKey: k.blocks, queryFn: () => api('/v1/social/blocks', blocksResponseSchema), select: (d) => d.blocked, ...fresh });

/**
 * Sets one person's relationship on every cached card (search, profiles, lists, posts), so a
 * button shows its new state at once (design: an optimistic button). Walks the cached data
 * rather than knowing each list's shape.
 */
function setRelationEverywhere(data: unknown, userId: string, relationship: Relationship): unknown {
  if (Array.isArray(data)) return data.map((x) => setRelationEverywhere(x, userId, relationship));
  if (!data || typeof data !== 'object') return data;
  const o = data as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(o)) out[key] = setRelationEverywhere(v, userId, relationship);
  if (o.id === userId && 'relationship' in o) {
    out.relationship = relationship;
    if (relationship === 'friends' || relationship === 'none') out.requestId = null;
  }
  return out;
}

/**
 * Every relationship change touches the same few lists (a profile, search, requests, friends, the
 * feed), so they share one mutation: it shows the new relationship at once, then refreshes them
 * all instead of each patching its own. These need a connection (they depend on the other
 * person's state), so they never queue offline: the buttons say so instead (useOnline).
 */
function useRelation<V>(name: string, call: (v: V) => Promise<unknown>, optimistic?: (v: V) => { userId: string; relationship: Relationship } | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ['social', 'relation', name],
    scope: { id: 'social-relation' },
    networkMode: 'always',
    mutationFn: call,
    onMutate: (v) => {
      const next = optimistic?.(v);
      if (next) qc.setQueriesData({ queryKey: k.all, predicate: (q) => q.queryKey[1] !== 'me' }, (d: unknown) => setRelationEverywhere(d, next.userId, next.relationship));
    },
    onSettled: () => qc.invalidateQueries({ queryKey: k.all, predicate: (q) => q.queryKey[1] !== 'me' && q.queryKey[1] !== 'admin' }),
  });
}

export const useSendRequest = () =>
  useRelation('request', ({ username }: { username: string; userId?: string }) => api('/v1/social/requests', ok, json('POST', { username })), (v) =>
    v.userId ? { userId: v.userId, relationship: 'requested' } : null,
  );
export const useAnswerRequest = () =>
  useRelation(
    'answer',
    ({ id, accept }: { id: string; accept: boolean; userId?: string }) => api(`/v1/social/requests/${enc(id)}/${accept ? 'accept' : 'decline'}`, ok, { method: 'POST' }),
    (v) => (v.userId ? { userId: v.userId, relationship: v.accept ? 'friends' : 'none' } : null),
  );
export const useCancelRequest = () =>
  useRelation('cancel', ({ id }: { id: string; userId?: string }) => api(`/v1/social/requests/${enc(id)}`, ok, { method: 'DELETE' }), (v) =>
    v.userId ? { userId: v.userId, relationship: 'none' } : null,
  );
export const useRemoveFriend = () =>
  useRelation('remove', (id: string) => api(`/v1/social/friends/${enc(id)}`, ok, { method: 'DELETE' }), (id) => ({ userId: id, relationship: 'none' }));
export const useMuteFriend = () => useRelation('mute', ({ id, muted }: { id: string; muted: boolean }) => api(`/v1/social/friends/${enc(id)}/mute`, ok, json('PUT', { muted })));
export const useBlock = () => useRelation('block', (id: string) => api(`/v1/social/blocks/${enc(id)}`, ok, { method: 'PUT' }));
export const useUnblock = () => useRelation('unblock', (id: string) => api(`/v1/social/blocks/${enc(id)}`, ok, { method: 'DELETE' }));
export const useReport = () => useRelation('report', (r: ReportRequest) => api('/v1/social/reports', ok, json('POST', r)));

// ── posts ──────────────────────────────────────────────────────────────────────

export const useItem = (key: string) => {
  const qc = useQueryClient();
  return useQuery({
    queryKey: k.item(key),
    queryFn: () => api(`/v1/social/items/${enc(key)}`, feedItemSchema),
    // Drawn at once from the feed or a profile when it was there.
    initialData: () => findCachedItem(qc.getQueriesData<{ pages: FeedPage[] }>({ queryKey: k.all }), key),
    initialDataUpdatedAt: 0,
    select: checked(feedItemSchema),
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

export function useAddComment(key: string) {
  const qc = useQueryClient();
  const edit = useEditItem();
  return useMutation({
    mutationKey: ['social', 'comment', key],
    mutationFn: (body: string) => api(`/v1/social/items/${enc(key)}/comments`, z.object({ id: z.string() }), json('POST', { body })),
    onSuccess: () => edit(key, (i) => ({ ...i, comments: i.comments + 1 })),
    onSettled: () => qc.invalidateQueries({ queryKey: k.comments(key) }),
  });
}

export function useDeleteComment(key: string) {
  const qc = useQueryClient();
  const edit = useEditItem();
  return useMutation({
    mutationKey: ['social', 'uncomment', key],
    mutationFn: (id: string) => api(`/v1/social/comments/${enc(id)}`, ok, { method: 'DELETE' }),
    onSuccess: () => edit(key, (i) => ({ ...i, comments: Math.max(0, i.comments - 1) })),
    onSettled: () => qc.invalidateQueries({ queryKey: k.comments(key) }),
  });
}

export const useCheerers = (key: string, enabled: boolean) =>
  useQuery({ queryKey: k.cheerers(key), enabled, queryFn: () => api(`/v1/social/items/${enc(key)}/cheers`, cheerersResponseSchema), select: (d) => d.users, ...fresh });

/** The owner takes someone's cheer off their own post. */
export function useRemoveCheer(key: string) {
  const qc = useQueryClient();
  const edit = useEditItem();
  return useMutation({
    mutationKey: ['social', 'uncheer', key],
    mutationFn: (userId: string) => api(`/v1/social/items/${enc(key)}/cheers/${enc(userId)}`, ok, { method: 'DELETE' }),
    onSuccess: () => edit(key, (i) => ({ ...i, cheers: Math.max(0, i.cheers - 1) })),
    onSettled: () => qc.invalidateQueries({ queryKey: k.cheerers(key) }),
  });
}

/** S9: what a friend's workout copies as (fetched when the user asks to copy). */
export const fetchCopySource = (key: string) => api(`/v1/social/items/${enc(key)}/copy`, copySourceSchema);

export function useAnswerTag() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ['social', 'tag'],
    mutationFn: ({ id, accept }: { id: string; accept: boolean }) => api(`/v1/social/tags/${enc(id)}`, ok, json('POST', { accept })),
    onSettled: () => qc.invalidateQueries({ queryKey: k.notifications }),
  });
}

// ── notifications, leaderboard, admin ──────────────────────────────────────────

export const useNotifications = () =>
  useQuery({ queryKey: k.notifications, queryFn: () => api('/v1/social/notifications', notificationsResponseSchema), select: checked(notificationsResponseSchema), ...fresh, refetchInterval: 120_000 });

/** Unread notifications (friend requests are notifications too), for the Network tab's count. */
export const useUnreadSocial = () => useNotifications().data?.unread ?? 0;

export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ['social', 'read'],
    mutationFn: (ids?: string[]) => api('/v1/social/notifications/read', ok, json('POST', ids ? { ids } : {})),
    onSettled: () => qc.invalidateQueries({ queryKey: k.notifications }),
  });
}

export const useLeaderboard = (by: LeaderboardBy) =>
  useQuery({ queryKey: k.leaderboard(by), queryFn: () => api(`/v1/social/leaderboard?tz=${tzOffset()}&by=${by}`, leaderboardResponseSchema), select: checked(leaderboardResponseSchema), ...fresh });

export const useAdminReports = (status: string) =>
  useQuery({ queryKey: k.adminReports(status), queryFn: () => api(`/v1/admin/reports?status=${enc(status)}`, adminReportsResponseSchema), select: (d) => d.reports, retry: false });

export function useSetReportStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ['social', 'admin', 'report'],
    mutationFn: ({ id, status }: { id: string; status: string }) => api(`/v1/admin/reports/${enc(id)}`, ok, json('PATCH', { status })),
    onSettled: () => qc.invalidateQueries({ queryKey: ['social', 'admin'] }),
  });
}

export const savePushToken = (token: string, platform: 'android' | 'ios') => api('/v1/social/push-token', ok, json('PUT', { token, platform }));
