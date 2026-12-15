import type { FastifyBaseLogger, FastifyPluginAsync, FastifyReply } from 'fastify';
import {
  DEFAULT_PRIVACY,
  SOCIAL_LIMITS,
  commentRequestSchema,
  parseItemKey,
  privacyPatchSchema,
  privacySettingsSchema,
  pushTokenRequestSchema,
  recordsBoard,
  recordEvents,
  reportRequestSchema,
  scopeCopy,
  shareSchema,
  tagAnswerSchema,
  usernameSchema,
  viewerCopy,
  weekStart,
  weeklyTotals,
  workoutSchema,
  shareContentKey,
  PREVIEW_VIEWER,
  LEADERBOARD_BY,
  VIEW_AS,
  type LeaderboardBy,
  REPORT_STATUSES,
  type AdminReport,
  type ApiError,
  type FeedItem,
  type FeedPage,
  type ItemRef,
  type LeaderboardResponse,
  type MyPrivacyResponse,
  type NotificationItem,
  type PrivacySettings,
  type ProfileView,
  type RequestsResponse,
  type SharedWorkout,
  type UserCard,
} from '@swole/shared';
import { z } from 'zod';
import { pushMessages, type PushClaim, type PushSender } from './push.js';
import type { SocialStore } from './store.js';

const fail = (reply: FastifyReply, status: number, body: ApiError) => reply.code(status).send(body);
const notFound = (reply: FastifyReply) => fail(reply, 404, { error: 'not_found', message: 'Not found' });
const bad = (reply: FastifyReply, message: string) => fail(reply, 400, { error: 'bad_request', code: 'invalid', message });
const uuid = z.uuid();

/** A user as the SQL returns it (social_card). */
interface RawCard {
  id: string;
  username: string;
  displayName: string | null;
  avatarPath: string | null;
  providerAvatarUrl: string | null;
  relationship?: UserCard['relationship'];
  requestId?: string | null;
  muted?: boolean;
  at?: string;
}

type BoardRow = { sessions: number; sets: number; volumeKg: number };
/** S14: the chosen figure first; the other two break ties. */
const LEADERBOARD_ORDER: Record<LeaderboardBy, (a: BoardRow, b: BoardRow) => number> = {
  sessions: (a, b) => b.sessions - a.sessions || b.sets - a.sets || b.volumeKg - a.volumeKg,
  volume: (a, b) => b.volumeKg - a.volumeKg || b.sessions - a.sessions || b.sets - a.sets,
};

/** A visible workout or share as the SQL returns it (social_items). */
interface RawItem {
  kind: 'share' | 'workout';
  ownerId: string;
  id: string;
  key: string;
  at: string;
  share: unknown;
  workout: unknown;
  showBody: boolean;
  showRecords: boolean;
  hideWeights: boolean;
  cheers: number;
  cheered: boolean;
  comments: number;
  companions: string[];
}
interface ViewFlags {
  showBody: boolean;
  showRecords: boolean;
  hideWeights: boolean;
}

const encodeCursor = (c: { at: string; key: string }) => Buffer.from(JSON.stringify(c)).toString('base64url');
function decodeCursor(raw: string): { at: string; key: string } | null {
  try {
    const v = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as { at?: unknown; key?: unknown };
    return typeof v.at === 'string' && typeof v.key === 'string' && !Number.isNaN(Date.parse(v.at)) ? { at: v.at, key: v.key } : null;
  } catch {
    return null;
  }
}
/** The viewer's UTC offset in minutes east (`?tz=330`), for week boundaries. */
const tzOf = (q: unknown) => {
  const n = Number((q as { tz?: string }).tz ?? 0);
  return Number.isInteger(n) && Math.abs(n) <= 14 * 60 ? n : 0;
};

export interface SocialDeps {
  store: SocialStore;
  push: PushSender;
  /** Users who may review reports (env ADMIN_USER_IDS). */
  admins: ReadonlySet<string>;
  now?: () => Date;
}

/** Turns notification ids into pushes. Best effort: the in-app list is the record. */
export function deliverer(store: SocialStore, push: PushSender, log: FastifyBaseLogger) {
  return (ids: (string | null | undefined)[]) => {
    const list = ids.filter((x): x is string => typeof x === 'string');
    if (!list.length) return;
    void (async () => {
      const claims = (await store.call<PushClaim[]>('social_claim_pushes', { ids: list })) ?? [];
      const messages = pushMessages(claims);
      if (!messages.length) return;
      const { deadTokens } = await push(messages);
      await store.dropPushTokens(deadTokens);
    })().catch((err: unknown) => log.warn({ err }, 'social push failed'));
  };
}

/**
 * After the owner's workouts reach the server: tag the friends they named and tell friends who
 * asked about new records (social_after_workout), then push. Called by POST /sync/push.
 */
export const afterWorkoutsPushed =
  (store: SocialStore, push: PushSender) =>
  async (userId: string, workoutIds: string[], log: FastifyBaseLogger) => {
    const deliver = deliverer(store, push, log);
    for (const id of workoutIds) {
      const ids = (await store.call<string[]>('social_after_workout', { owner: userId, workout: id })) ?? [];
      deliver(ids);
    }
  };

/**
 * Friends, privacy and sharing (ADR 0029). Mounted in the protected scope, so agents' tokens never
 * reach it (design decision 7). The viewer is always the verified caller.
 */
export const socialRoutes =
  ({ store, push, admins, now = () => new Date() }: SocialDeps): FastifyPluginAsync =>
  async (app) => {
    const deliver = deliverer(store, push, app.log);
    const avatar = (c: RawCard) => (c.avatarPath ? store.avatarUrl(c.avatarPath) : c.providerAvatarUrl);
    const card = (c: RawCard): UserCard => ({
      id: c.id,
      username: c.username,
      displayName: c.displayName,
      avatarUrl: avatar(c),
      relationship: c.relationship ?? 'none',
      requestId: c.requestId ?? null,
    });

    // Cards and body fractions are looked up once per request.
    const cardsFor = (viewer: string) => {
      const cache = new Map<string, Promise<UserCard | null>>();
      return (uid: string) => {
        if (!cache.has(uid)) cache.set(uid, store.call<RawCard>('social_card', { viewer, uid }).then((c) => (c ? card(c) : null)));
        return cache.get(uid)!;
      };
    };
    const fractionsFor = async (owner: string, exerciseIds: string[]) => {
      const map = (await store.call<Record<string, number>>('social_body_fractions', { owner, ids: [...new Set(exerciseIds)] })) ?? {};
      return (id: string) => map[id] ?? 0;
    };

    /** A workout document as this viewer may see it; null when it fails its schema. */
    const copyOf = async (owner: string, doc: unknown, flags: ViewFlags, o: { includeNote: boolean; hideWeights: boolean }): Promise<SharedWorkout | null> => {
      const w = workoutSchema.safeParse(doc);
      if (!w.success) return null;
      const bodyFraction = await fractionsFor(owner, w.data.exercises.map((e) => e.exerciseId));
      return viewerCopy(w.data, { ...o, showBody: flags.showBody, showRecords: flags.showRecords, bodyFraction });
    };

    const toItem = async (raw: RawItem, cardOf: (uid: string) => Promise<UserCard | null>): Promise<FeedItem | null> => {
      const owner = await cardOf(raw.ownerId);
      if (!owner) return null;
      const share = raw.share ? shareSchema.safeParse(raw.share).data : null;
      if (raw.kind === 'share' && !share) return null;
      const full = await copyOf(raw.ownerId, raw.workout, raw, {
        includeNote: share?.includeNote ?? false,
        hideWeights: share ? share.hideWeights : raw.hideWeights,
      });
      const workout = full && share ? scopeCopy(full, share) : full;
      if (!workout) return null;
      // "edited": what a friend can see of the workout changed since it was shared (not its audience or tags).
      const source = share?.contentKey ? workoutSchema.safeParse(raw.workout).data : undefined;
      const edited = !!source && shareContentKey(source, share!) !== share!.contentKey;
      const companions = (await Promise.all(raw.companions.map(cardOf))).filter((c): c is UserCard => c != null);
      return {
        key: raw.key,
        ref: { kind: raw.kind, ownerId: raw.ownerId, id: raw.id },
        owner,
        at: new Date(raw.at).toISOString(),
        share: share ? { kind: share.kind, caption: share.caption } : null,
        workout,
        edited,
        companions,
        cheers: raw.cheers,
        cheered: raw.cheered,
        comments: raw.comments,
      };
    };

    const page = async (viewer: string, profileOwner: string | null, rawCursor: string | undefined, reply: FastifyReply): Promise<FeedPage | void> => {
      const after = rawCursor ? decodeCursor(rawCursor) : null;
      if (rawCursor && !after) return bad(reply, 'Bad cursor');
      const raw =
        (await store.call<RawItem[]>('social_items', {
          viewer,
          profile_owner: profileOwner,
          before_at: after?.at ?? null,
          before_key: after?.key ?? null,
          max_rows: SOCIAL_LIMITS.feedPage,
        })) ?? [];
      const cardOf = cardsFor(viewer);
      const items = (await Promise.all(raw.map((r) => toItem(r, cardOf)))).filter((i): i is FeedItem => i != null);
      const last = raw.at(-1);
      return { items, cursor: raw.length === SOCIAL_LIMITS.feedPage && last ? encodeCursor({ at: last.at, key: last.key }) : null };
    };

    /** The profile row (with its owner's id), or null when hidden from this viewer. */
    const profileOf = (viewer: string, username: string) =>
      store.call<Omit<ProfileView, 'user' | 'stats'> & { user: RawCard; ownerId: string }>('social_profile', { viewer, uname: username });

    const itemRef = (key: string): ItemRef | null => parseItemKey(key);

    /**
     * Who reads a profile: the caller, or on their own profile with `?as=friend|public` (S7), a
     * stand-in viewer that the SQL treats as a friend (social_preview_friend) or as a stranger.
     */
    const viewerOf = async (req: { auth: { claims: { sub: string } }; query: unknown }, username: string): Promise<string> => {
      const caller = req.auth.claims.sub;
      const as = z.enum(VIEW_AS).safeParse((req.query as { as?: string }).as).data;
      if (!as) return caller;
      const own = await profileOf(caller, username);
      return own?.user.relationship === 'self' ? PREVIEW_VIEWER[as] : caller;
    };

    // ── my privacy ────────────────────────────────────────────────────────────

    const mine = async (uid: string): Promise<MyPrivacyResponse> => {
      const raw = await store.call<unknown>('social_settings_of', { uid });
      const settings = privacySettingsSchema.safeParse(raw).data ?? DEFAULT_PRIVACY;
      return { settings, bio: await store.bio(uid), minor: await store.isMinor(uid) };
    };

    app.get('/v1/social/me', async (req): Promise<MyPrivacyResponse> => mine(req.auth.claims.sub));

    app.patch('/v1/social/me', async (req, reply): Promise<MyPrivacyResponse | void> => {
      const parsed = privacyPatchSchema.safeParse(req.body ?? {});
      if (!parsed.success) return bad(reply, parsed.error.issues[0]?.message ?? 'Invalid settings');
      const uid = req.auth.claims.sub;
      const { bio, audiences, notify, ...rest } = parsed.data;
      const cur = (await mine(uid)).settings;
      const next: PrivacySettings = {
        ...cur,
        ...rest,
        audiences: { ...cur.audiences, ...audiences },
        notify: { ...cur.notify, ...notify },
      };
      const ok = privacySettingsSchema.safeParse(next);
      if (!ok.success) return bad(reply, ok.error.issues[0]?.message ?? 'Invalid settings');
      await store.saveSettings(uid, ok.data, bio);
      return mine(uid);
    });

    // ── people ────────────────────────────────────────────────────────────────

    app.get('/v1/social/search', async (req, reply) => {
      const q = String((req.query as { q?: string }).q ?? '').trim().toLowerCase().slice(0, SOCIAL_LIMITS.searchMaxChars);
      if (q.length < SOCIAL_LIMITS.searchMinChars) return bad(reply, `Type at least ${SOCIAL_LIMITS.searchMinChars} characters`);
      const raw = (await store.call<RawCard[]>('social_search', { viewer: req.auth.claims.sub, q, max_rows: SOCIAL_LIMITS.searchResults })) ?? [];
      return { users: raw.filter(Boolean).map(card) };
    });

    app.get<{ Params: { username: string } }>('/v1/social/users/:username', async (req, reply): Promise<ProfileView | void> => {
      const viewer = await viewerOf(req, req.params.username);
      const p = await profileOf(viewer, req.params.username);
      if (!p) return notFound(reply);
      let stats: ProfileView['stats'] = null;
      if (p.can.stats) {
        const tz = tzOf(req.query);
        const since = new Date(weekStart(now(), tz).getTime() - (SOCIAL_LIMITS.statsWeeks - 1) * 7 * 86_400_000);
        const rows = (await store.call<Parameters<typeof weeklyTotals>[0][number][]>('social_stat_workouts', { viewer, owner: p.ownerId, since: since.toISOString() })) ?? [];
        stats = weeklyTotals(rows, now(), tz, SOCIAL_LIMITS.statsWeeks);
      }
      const { ownerId: _ownerId, user, ...rest } = p;
      return { ...rest, user: card(user), stats };
    });

    app.get<{ Params: { username: string }; Querystring: { cursor?: string } }>('/v1/social/users/:username/items', async (req, reply) => {
      const viewer = await viewerOf(req, req.params.username);
      const p = await profileOf(viewer, req.params.username);
      if (!p) return notFound(reply);
      // Each share and workout carries its own audience; the SQL checks it per item.
      if (!p.open) return { items: [], cursor: null };
      return page(viewer, p.ownerId, req.query.cursor, reply);
    });

    /** The owner's visible record workouts as viewer copies (records only). */
    const recordCopies = async (viewer: string, owner: string): Promise<SharedWorkout[] | null> => {
      const docs = await store.call<unknown[]>('social_record_workouts', { viewer, owner });
      if (!docs) return null;
      const flags = (await store.call<ViewFlags>('social_view_flags', { viewer, owner }))!;
      const copies = await Promise.all(docs.map((d) => copyOf(owner, d, flags, { includeNote: false, hideWeights: flags.hideWeights })));
      return copies.filter((c): c is SharedWorkout => c != null);
    };

    app.get<{ Params: { username: string } }>('/v1/social/users/:username/records', async (req, reply) => {
      const viewer = await viewerOf(req, req.params.username);
      const p = await profileOf(viewer, req.params.username);
      if (!p) return notFound(reply);
      const copies = p.can.records ? await recordCopies(viewer, p.ownerId) : null;
      return { records: copies ? recordsBoard(copies) : [] };
    });

    // Achievements are not built yet (design doc): the switch exists and the list is empty.
    app.get<{ Params: { username: string } }>('/v1/social/users/:username/achievements', async (req, reply) => {
      const p = await profileOf(await viewerOf(req, req.params.username), req.params.username);
      if (!p) return notFound(reply);
      return { achievements: [] };
    });

    app.get<{ Params: { username: string } }>('/v1/social/users/:username/friends', async (req, reply) => {
      const viewer = await viewerOf(req, req.params.username);
      const p = await profileOf(viewer, req.params.username);
      if (!p) return notFound(reply);
      const raw = p.can.friendsList ? await store.call<RawCard[]>('social_friends_of', { viewer, owner: p.ownerId }) : null;
      if (!raw) return fail(reply, 403, { error: 'forbidden', message: 'Their friends list is private' });
      return { friends: raw.map((c) => ({ ...card(c), muted: false })) };
    });

    // S10: compare a lift with a friend.
    app.get<{ Params: { username: string; exerciseId: string } }>('/v1/social/users/:username/compare/:exerciseId', async (req, reply) => {
      const viewer = req.auth.claims.sub;
      const p = await profileOf(viewer, req.params.username);
      if (!p) return notFound(reply);
      const copies = p.can.records ? ((await recordCopies(viewer, p.ownerId)) ?? []) : [];
      const ex = req.params.exerciseId;
      return { friend: card(p.user), records: recordsBoard(copies).filter((r) => r.exerciseId === ex), events: recordEvents(copies, ex) };
    });

    // ── requests and friends ──────────────────────────────────────────────────

    app.get('/v1/social/requests', async (req): Promise<RequestsResponse> => {
      const viewer = req.auth.claims.sub;
      const l = (await store.call<{ incoming: { id: string; from: RawCard; at: string }[]; sent: { id: string; to: RawCard; at: string }[] }>('social_lists', { viewer }))!;
      return {
        incoming: l.incoming.map((r) => ({ id: r.id, from: card(r.from), at: new Date(r.at).toISOString() })),
        sent: l.sent.map((r) => ({ id: r.id, to: card(r.to), at: new Date(r.at).toISOString() })),
      };
    });

    app.post('/v1/social/requests', async (req, reply) => {
      const parsed = z.object({ username: usernameSchema }).safeParse(req.body ?? {});
      if (!parsed.success) return bad(reply, 'Username required');
      const r = (await store.call<{ result: string; notification?: string }>('social_request', { viewer: req.auth.claims.sub, uname: parsed.data.username }))!;
      deliver([r.notification]);
      if (r.result === 'not_found') return notFound(reply);
      if (r.result === 'rate_limited') return fail(reply, 429, { error: 'rate_limited', code: 'rate_limited', message: `You can send ${SOCIAL_LIMITS.requestsPerDay} requests a day` });
      if (r.result === 'too_many_pending')
        return fail(reply, 429, { error: 'rate_limited', code: 'too_many_pending', message: `You have ${SOCIAL_LIMITS.pendingRequests} requests waiting; cancel some first` });
      return { result: r.result };
    });

    for (const [action, accept] of [['accept', true], ['decline', false]] as const) {
      app.post<{ Params: { id: string } }>(`/v1/social/requests/:id/${action}`, async (req, reply) => {
        if (!uuid.safeParse(req.params.id).success) return notFound(reply);
        const r = (await store.call<{ result: string; notification?: string }>('social_answer_request', { viewer: req.auth.claims.sub, request_id: req.params.id, accept }))!;
        if (r.result === 'not_found') return notFound(reply);
        deliver([r.notification]);
        return { result: r.result };
      });
    }

    app.delete<{ Params: { id: string } }>('/v1/social/requests/:id', async (req, reply) => {
      if (!uuid.safeParse(req.params.id).success) return notFound(reply);
      const ok = await store.call<boolean>('social_cancel_request', { viewer: req.auth.claims.sub, request_id: req.params.id });
      return ok ? { result: 'cancelled' } : notFound(reply);
    });

    app.get('/v1/social/friends', async (req) => {
      const l = (await store.call<{ friends: RawCard[] }>('social_lists', { viewer: req.auth.claims.sub }))!;
      return { friends: l.friends.map((c) => ({ ...card(c), muted: c.muted ?? false })).sort((a, b) => a.username.localeCompare(b.username)) };
    });

    app.delete<{ Params: { id: string } }>('/v1/social/friends/:id', async (req, reply) => {
      if (!uuid.safeParse(req.params.id).success) return notFound(reply);
      return (await store.call<boolean>('social_remove_friend', { viewer: req.auth.claims.sub, other: req.params.id })) ? { result: 'removed' } : notFound(reply);
    });

    app.put<{ Params: { id: string } }>('/v1/social/friends/:id/mute', async (req, reply) => {
      const parsed = z.object({ muted: z.boolean() }).safeParse(req.body ?? {});
      if (!parsed.success || !uuid.safeParse(req.params.id).success) return bad(reply, 'muted required');
      return (await store.call<boolean>('social_mute', { viewer: req.auth.claims.sub, other: req.params.id, muted: parsed.data.muted }))
        ? { muted: parsed.data.muted }
        : notFound(reply);
    });

    app.get('/v1/social/blocks', async (req) => {
      const l = (await store.call<{ blocked: RawCard[] }>('social_lists', { viewer: req.auth.claims.sub }))!;
      return { blocked: l.blocked.map((c) => ({ id: c.id, username: c.username, displayName: c.displayName, avatarUrl: avatar(c), at: new Date(c.at!).toISOString() })) };
    });

    app.put<{ Params: { id: string } }>('/v1/social/blocks/:id', async (req, reply) => {
      if (!uuid.safeParse(req.params.id).success) return notFound(reply);
      return (await store.call<boolean>('social_block', { viewer: req.auth.claims.sub, other: req.params.id })) ? { result: 'blocked' } : notFound(reply);
    });

    app.delete<{ Params: { id: string } }>('/v1/social/blocks/:id', async (req, reply) => {
      if (!uuid.safeParse(req.params.id).success) return notFound(reply);
      return (await store.call<boolean>('social_unblock', { viewer: req.auth.claims.sub, other: req.params.id })) ? { result: 'unblocked' } : notFound(reply);
    });

    // ── feed, items, cheers, comments, copy ───────────────────────────────────

    app.get<{ Querystring: { cursor?: string } }>('/v1/social/feed', async (req, reply) => page(req.auth.claims.sub, null, req.query.cursor, reply));

    app.get<{ Params: { key: string } }>('/v1/social/items/:key', async (req, reply) => {
      const ref = itemRef(req.params.key);
      if (!ref) return notFound(reply);
      const viewer = req.auth.claims.sub;
      const raw = await store.call<RawItem>('social_item', { viewer, item_kind: ref.kind, owner: ref.ownerId, item: ref.id });
      const item = raw ? await toItem(raw, cardsFor(viewer)) : null;
      return item ?? notFound(reply);
    });

    const cheer = (on: boolean) => async (req: { params: { key: string }; auth: { claims: { sub: string } } }, reply: FastifyReply) => {
      const ref = itemRef(req.params.key);
      if (!ref) return notFound(reply);
      const r = (await store.call<{ result: string; notification?: string }>('social_cheer', { viewer: req.auth.claims.sub, item_kind: ref.kind, owner: ref.ownerId, item: ref.id, cheer: on }))!;
      if (r.result === 'not_found') return notFound(reply);
      deliver([r.notification]);
      return { cheered: on };
    };
    app.put<{ Params: { key: string } }>('/v1/social/items/:key/cheer', (req, reply) => cheer(true)(req, reply));

    app.get<{ Params: { key: string } }>('/v1/social/items/:key/cheers', async (req, reply) => {
      const ref = itemRef(req.params.key);
      if (!ref) return notFound(reply);
      const raw = await store.call<RawCard[]>('social_cheerers', { viewer: req.auth.claims.sub, item_kind: ref.kind, owner: ref.ownerId, item: ref.id });
      return raw ? { users: raw.filter(Boolean).map(card) } : notFound(reply);
    });

    // The owner removes someone's cheer (reactions stay after unfriending unless you remove them).
    app.delete<{ Params: { key: string; userId: string } }>('/v1/social/items/:key/cheers/:userId', async (req, reply) => {
      const ref = itemRef(req.params.key);
      if (!ref || ref.ownerId !== req.auth.claims.sub || !uuid.safeParse(req.params.userId).success) return notFound(reply);
      const ok = await store.call<boolean>('social_remove_cheer', { viewer: ref.ownerId, item_kind: ref.kind, item: ref.id, cheerer: req.params.userId });
      return ok ? { result: 'removed' } : notFound(reply);
    });
    app.delete<{ Params: { key: string } }>('/v1/social/items/:key/cheer', (req, reply) => cheer(false)(req, reply));

    app.get<{ Params: { key: string } }>('/v1/social/items/:key/comments', async (req, reply) => {
      const ref = itemRef(req.params.key);
      if (!ref) return notFound(reply);
      const raw = await store.call<{ id: string; author: RawCard; body: string; at: string; mine: boolean }[]>('social_comments', {
        viewer: req.auth.claims.sub,
        item_kind: ref.kind,
        owner: ref.ownerId,
        item: ref.id,
      });
      if (!raw) return notFound(reply);
      return { comments: raw.map((c) => ({ ...c, author: card(c.author), at: new Date(c.at).toISOString() })) };
    });

    app.post<{ Params: { key: string } }>('/v1/social/items/:key/comments', async (req, reply) => {
      const ref = itemRef(req.params.key);
      if (!ref) return notFound(reply);
      const parsed = commentRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) return bad(reply, parsed.error.issues[0]?.message ?? 'Invalid comment');
      const r = (await store.call<{ result: string; id?: string; notification?: string }>('social_comment', {
        viewer: req.auth.claims.sub,
        item_kind: ref.kind,
        owner: ref.ownerId,
        item: ref.id,
        body: parsed.data.body,
      }))!;
      if (r.result === 'not_found') return notFound(reply);
      deliver([r.notification]);
      return { id: r.id };
    });

    app.delete<{ Params: { id: string } }>('/v1/social/comments/:id', async (req, reply) => {
      if (!uuid.safeParse(req.params.id).success) return notFound(reply);
      return (await store.call<boolean>('social_delete_comment', { viewer: req.auth.claims.sub, comment_id: req.params.id })) ? { result: 'deleted' } : notFound(reply);
    });

    // S9: copy a friend's workout as a template (the app builds the template from this).
    app.get<{ Params: { key: string } }>('/v1/social/items/:key/copy', async (req, reply) => {
      const ref = itemRef(req.params.key);
      if (!ref) return notFound(reply);
      const viewer = req.auth.claims.sub;
      // A share names its workout in its own document.
      let workoutId = ref.id;
      if (ref.kind === 'share') {
        const raw = await store.call<RawItem>('social_item', { viewer, item_kind: ref.kind, owner: ref.ownerId, item: ref.id });
        const share = raw ? shareSchema.safeParse(raw.share).data : null;
        if (!share) return notFound(reply);
        workoutId = share.workoutId;
      }
      const src = await store.call<{ workout: unknown; exercises: { id: string; doc: unknown }[] }>('social_copy_source', { viewer, owner: ref.ownerId, workout: workoutId });
      if (!src) return fail(reply, 403, { error: 'forbidden', message: "They don't allow copying their workouts" });
      const flags = (await store.call<ViewFlags>('social_view_flags', { viewer, owner: ref.ownerId }))!;
      const workout = await copyOf(ref.ownerId, src.workout, { ...flags, showRecords: false }, { includeNote: false, hideWeights: flags.hideWeights });
      if (!workout) return notFound(reply);
      return { workout, exercises: src.exercises };
    });

    // ── tags, notifications, push ─────────────────────────────────────────────

    app.post<{ Params: { id: string } }>('/v1/social/tags/:id', async (req, reply) => {
      const parsed = tagAnswerSchema.safeParse(req.body ?? {});
      if (!parsed.success || !uuid.safeParse(req.params.id).success) return bad(reply, 'accept required');
      const r = (await store.call<{ result: string; notification?: string }>('social_answer_tag', { viewer: req.auth.claims.sub, tag: req.params.id, accept: parsed.data.accept }))!;
      if (r.result === 'not_found') return notFound(reply);
      deliver([r.notification]);
      return { result: parsed.data.accept ? 'accepted' : 'declined' };
    });

    app.get('/v1/social/notifications', async (req) => {
      const r = (await store.call<{ items: (Omit<NotificationItem, 'actor'> & { actor: RawCard })[]; unread: number }>('social_notifications_of', {
        viewer: req.auth.claims.sub,
        max_rows: SOCIAL_LIMITS.notificationsPage,
      }))!;
      return { items: r.items.filter((n) => n.actor).map((n) => ({ ...n, actor: card(n.actor), at: new Date(n.at).toISOString() })), unread: r.unread };
    });

    app.post('/v1/social/notifications/read', async (req, reply) => {
      const parsed = z.object({ ids: z.array(z.uuid()).max(SOCIAL_LIMITS.notificationsPage).optional() }).safeParse(req.body ?? {});
      if (!parsed.success) return bad(reply, 'ids must be a list');
      await store.markRead(req.auth.claims.sub, parsed.data.ids ?? null);
      return { result: 'ok' };
    });

    app.put('/v1/social/push-token', async (req, reply) => {
      const parsed = pushTokenRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) return bad(reply, 'token and platform required');
      await store.savePushToken(req.auth.claims.sub, parsed.data.token, parsed.data.platform);
      return { result: 'ok' };
    });

    app.delete('/v1/social/push-token', async (req, reply) => {
      const parsed = pushTokenRequestSchema.pick({ token: true }).safeParse(req.body ?? {});
      if (!parsed.success) return bad(reply, 'token required');
      await store.dropPushToken(req.auth.claims.sub, parsed.data.token);
      return { result: 'ok' };
    });

    // S14: weekly friends leaderboard, opt-in.
    app.get('/v1/social/leaderboard', async (req): Promise<LeaderboardResponse> => {
      const viewer = req.auth.claims.sub;
      const tz = tzOf(req.query);
      const start = weekStart(now(), tz);
      const by = z.enum(LEADERBOARD_BY).catch('sessions').parse((req.query as { by?: string }).by);
      const raw = (await store.call<{ user: RawCard; workouts: Parameters<typeof weeklyTotals>[0][number][] }[]>('social_leaderboard', { viewer, since: start.toISOString() })) ?? [];
      const rows = raw
        .map((r) => ({ user: card(r.user), ...weeklyTotals(r.workouts, now(), tz, 1)[0]! }))
        .map(({ weekStart: _w, ...r }) => r)
        .sort((a, b) => LEADERBOARD_ORDER[by](a, b) || a.user.username.localeCompare(b.user.username));
      return { weekStart: start.toISOString(), rows, joined: rows.some((r) => r.user.id === viewer) };
    });

    // ── reports ───────────────────────────────────────────────────────────────

    app.post('/v1/social/reports', async (req, reply) => {
      const parsed = reportRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) return bad(reply, parsed.error.issues[0]?.message ?? 'Invalid report');
      const viewer = req.auth.claims.sub;
      if (parsed.data.userId === viewer) return bad(reply, "You can't report yourself");
      await store.report(viewer, parsed.data);
      if (parsed.data.block) await store.call<boolean>('social_block', { viewer, other: parsed.data.userId });
      return { result: 'reported' };
    });

    const isAdmin = (uid: string) => admins.has(uid);

    app.get('/v1/admin/reports', async (req, reply) => {
      if (!isAdmin(req.auth.claims.sub)) return notFound(reply);
      const status = z.enum(REPORT_STATUSES).catch('open').parse((req.query as { status?: string }).status);
      const rows = await store.adminReports(status);
      const cardOf = cardsFor(req.auth.claims.sub);
      const reports: AdminReport[] = [];
      for (const r of rows) {
        const target = await cardOf(r.target_id);
        const reporter = r.reporter_id ? await cardOf(r.reporter_id) : null;
        if (!target || !reporter) continue;
        reports.push({
          id: r.id,
          reporter,
          target,
          item: r.item_kind && r.item_owner && r.item_id ? { kind: r.item_kind, ownerId: r.item_owner, id: r.item_id } : null,
          commentId: r.comment_id,
          comment: r.comment,
          reason: r.reason,
          note: r.note,
          status: r.status,
          at: new Date(r.created_at).toISOString(),
        });
      }
      return { reports };
    });

    app.patch<{ Params: { id: string } }>('/v1/admin/reports/:id', async (req, reply) => {
      if (!isAdmin(req.auth.claims.sub)) return notFound(reply);
      const parsed = z.object({ status: z.enum(REPORT_STATUSES) }).safeParse(req.body ?? {});
      if (!parsed.success || !uuid.safeParse(req.params.id).success) return bad(reply, 'status required');
      return (await store.setReportStatus(req.params.id, parsed.data.status)) ? { status: parsed.data.status } : notFound(reply);
    });
  };
