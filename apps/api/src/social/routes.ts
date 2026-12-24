import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import {
  SOCIAL_LIMITS,
  commentRequestSchema,
  customExerciseSchema,
  parseItemKey,
  recordsBoard,
  recordEvents,
  reportRequestSchema,
  scopeCopy,
  tagAnswerSchema,
  usernameSchema,
  viewerCopy,
  weekStart,
  localDay,
  summaryWindow,
  friendDietSummary,
  friendSleepSummary,
  friendBodySummary,
  rankFor,
  weeklyTotals,
  shareContentKey,
  PREVIEW_VIEWER,
  LEADERBOARD_BY,
  VIEW_AS,
  type LeaderboardBy,
  REPORT_STATUSES,
  type AdminReport,
  type ApiError,
  type CopySource,
  type FeedItem,
  type FeedPage,
  type ItemRef,
  type LeaderboardResponse,
  type MyPrivacyResponse,
  type NotificationItem,
  type ProfileView,
  type RequestsResponse,
  type SharedWorkout,
  type UserCard,
  type Workout,
} from '@swole/shared';
import { z } from 'zod';
import { countedOf, exerciseOf, foodEntriesOf, revisionsOf, shareOf, sleepSessionsOf, weighInsOf, workoutOf, type LifestyleRows, type RowSetJson, type SocialStore } from './store.js';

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
  /** The share's row (a share item). */
  share: Record<string, unknown> | null;
  /** The workout's rows. */
  workout: RowSetJson;
  showBody: boolean;
  showRecords: boolean;
  hideWeights: boolean;
  cheers: number;
  cheered: boolean;
  comments: number;
  companions: string[];
}
/** A report in the admin queue as the SQL returns it (social_admin_reports). */
interface RawReport {
  id: string;
  reporter_id: string | null;
  target_id: string;
  item_kind: 'share' | 'workout' | null;
  item_owner: string | null;
  item_id: string | null;
  comment_id: string | null;
  comment: string | null;
  reason: AdminReport['reason'];
  note: string;
  status: AdminReport['status'];
  created_at: string;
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
const tzSchema = z.string().regex(/^-?\d+$/).transform(Number).pipe(z.int().min(-14 * 60).max(14 * 60));
/** Null when it is missing or not an offset: the route answers 400 (ADR 0031). */
const tzOf = (q: unknown): number | null => tzSchema.safeParse((q as { tz?: string }).tz).data ?? null;
const BAD_TZ = 'tz must be your UTC offset in minutes';
const viewAs = z.enum(VIEW_AS).optional();

export interface SocialDeps {
  store: SocialStore;
  /** Users who may review reports (env ADMIN_USER_IDS). */
  admins: ReadonlySet<string>;
  now?: () => Date;
}

/**
 * Friends, privacy and sharing (ADR 0029). Mounted in the protected scope, so agents' tokens never
 * reach it (design decision 7). The viewer is always the verified caller.
 */
export const socialRoutes =
  ({ store, admins, now = () => new Date() }: SocialDeps): FastifyPluginAsync =>
  async (app) => {
    // A preview asked for with a word that isn't one must never show the owner's own view instead.
    app.addHook('preHandler', async (req, reply) => {
      if (!viewAs.safeParse((req.query as { as?: string }).as).success) return bad(reply, `as must be one of ${VIEW_AS.join(', ')}`);
    });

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
      const map = (await store.call<Record<string, number>>('social_body_fractions', { owner, exercise_ids: [...new Set(exerciseIds)] })) ?? {};
      return (id: string) => map[id] ?? 0;
    };

    /** A workout as this viewer may see it. */
    const copyOf = async (owner: string, set: RowSetJson, flags: ViewFlags, o: { includeNote: boolean; hideWeights: boolean }): Promise<SharedWorkout | null> => {
      const w = workoutOf(set);
      if (!w) return null;
      const bodyFraction = await fractionsFor(owner, w.exercises.map((e) => e.exerciseId));
      return viewerCopy(w, { ...o, showBody: flags.showBody, showRecords: flags.showRecords, bodyFraction, counted: countedOf(set) });
    };

    const toItem = async (raw: RawItem, cardOf: (uid: string) => Promise<UserCard | null>): Promise<FeedItem | null> => {
      const owner = await cardOf(raw.ownerId);
      if (!owner) return null;
      const share = raw.share ? shareOf(raw.share) : null;
      if (raw.kind === 'share' && !share) return null;
      const source = workoutOf(raw.workout);
      const full = await copyOf(raw.ownerId, raw.workout, raw, {
        includeNote: share?.includeNote ?? false,
        hideWeights: share ? share.hideWeights : raw.hideWeights,
      });
      const workout = full && share ? scopeCopy(full, share) : full;
      if (!workout) return null;
      // "edited": what a friend can see of the workout changed since it was shared (not its audience or tags).
      const edited = !!share?.contentKey && !!source && shareContentKey(source, share) !== share.contentKey;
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
      const as = viewAs.parse((req.query as { as?: string }).as);
      if (!as) return caller;
      const own = await profileOf(caller, username);
      return own?.user.relationship === 'self' ? PREVIEW_VIEWER[as] : caller;
    };

    // ── my privacy ────────────────────────────────────────────────────────────

    // Changes go through the update_privacy command (POST /v1/sync/push).
    app.get('/v1/social/me', async (req): Promise<MyPrivacyResponse> => store.mine(req.auth.claims.sub));

    // ── people ────────────────────────────────────────────────────────────────

    app.get('/v1/social/search', async (req, reply) => {
      const q = String((req.query as { q?: string }).q ?? '').trim().toLowerCase().slice(0, SOCIAL_LIMITS.searchMaxChars);
      if (q.length < SOCIAL_LIMITS.searchMinChars) return bad(reply, `Type at least ${SOCIAL_LIMITS.searchMinChars} characters`);
      const raw = (await store.call<RawCard[]>('social_search', { viewer: req.auth.claims.sub, q })) ?? [];
      return { users: raw.filter(Boolean).map(card) };
    });

    app.get<{ Params: { username: string } }>('/v1/social/users/:username', async (req, reply): Promise<ProfileView | void> => {
      const tz = tzOf(req.query);
      if (tz === null) return bad(reply, BAD_TZ);
      const viewer = await viewerOf(req, req.params.username);
      const p = await profileOf(viewer, req.params.username);
      if (!p) return notFound(reply);
      let stats: ProfileView['stats'] = null;
      if (p.can.stats) {
        const since = new Date(weekStart(now(), tz).getTime() - (SOCIAL_LIMITS.statsWeeks - 1) * 7 * 86_400_000);
        const rows = (await store.call<RowSetJson[]>('social_stat_workouts', { viewer, owner: p.ownerId, since: since.toISOString() })) ?? [];
        stats = weeklyTotals(rows.map(workoutOf).filter((w): w is Workout => w != null), now(), tz, SOCIAL_LIMITS.statsWeeks, countedOf(rows[0] ?? {}));
      }
      // Friends' lifestyle summaries (lifestyle 2.12): rows under the access rule, figures by the shared functions.
      const endDay = localDay(now().toISOString(), tz);
      const rows = async <K extends keyof LifestyleRows>(kind: K, days: number): Promise<LifestyleRows[K] | null> =>
        store.call<LifestyleRows[K]>('social_lifestyle_rows', { viewer, owner: p.ownerId, data_kind: kind, from_day: summaryWindow(endDay, days).since, to_day: endDay });
      const [diet, sleep, body] = await Promise.all([
        p.can.diet ? rows('diet', SOCIAL_LIMITS.summaryDays) : null,
        p.can.sleep ? rows('sleep', SOCIAL_LIMITS.summaryDays) : null,
        // The rate needs the owner's whole rate window (14 or 28 days, never more than the summary's).
        p.can.body ? rows('body', SOCIAL_LIMITS.summaryDays) : null,
      ]);
      const { ownerId: _ownerId, user, ...rest } = p;
      return {
        ...rest,
        user: card(user),
        stats,
        diet: diet && friendDietSummary(foodEntriesOf(diet.entries), revisionsOf(diet.revisions), endDay, SOCIAL_LIMITS.summaryDays),
        sleep: sleep && friendSleepSummary(sleepSessionsOf(sleep.sessions), new Set(sleep.manualSources), endDay, SOCIAL_LIMITS.summaryDays),
        bodyTrend:
          body &&
          friendBodySummary(weighInsOf(body.weighIns), { rank: rankFor('weight', body.preferences, body.sources), endDay, windowDays: body.rateWindowDays, hideNumbers: body.hideNumbers }),
      };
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
      const sets = await store.call<RowSetJson[]>('social_record_workouts', { viewer, owner });
      if (!sets) return null;
      const flags = (await store.call<ViewFlags>('social_view_flags', { viewer, owner }))!;
      const copies = await Promise.all(sets.map((d) => copyOf(owner, d, flags, { includeNote: false, hideWeights: flags.hideWeights })));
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
        if (!raw?.share) return notFound(reply);
        workoutId = shareOf(raw.share).workoutId;
      }
      const src = await store.call<{ workout: RowSetJson; exercises: RowSetJson[] }>('social_copy_source', { viewer, owner: ref.ownerId, workout: workoutId });
      if (!src) return fail(reply, 403, { error: 'forbidden', message: "They don't allow copying their workouts" });
      const flags = (await store.call<ViewFlags>('social_view_flags', { viewer, owner: ref.ownerId }))!;
      const workout = await copyOf(ref.ownerId, src.workout, { ...flags, showRecords: false }, { includeNote: false, hideWeights: flags.hideWeights });
      if (!workout) return notFound(reply);
      return { workout, exercises: src.exercises.map((set) => customExerciseSchema.parse(exerciseOf(set))) } satisfies CopySource;
    });

    // ── tags, notifications, push ─────────────────────────────────────────────

    // A tag is answered by the workout's item key (workout.<owner>.<id>).
    app.post<{ Params: { key: string } }>('/v1/social/tags/:key', async (req, reply) => {
      const parsed = tagAnswerSchema.safeParse(req.body ?? {});
      const ref = itemRef(req.params.key);
      if (!parsed.success) return bad(reply, 'accept required');
      if (!ref || ref.kind !== 'workout') return notFound(reply);
      const r = (await store.call<{ result: string; notification?: string }>('social_answer_tag', {
        viewer: req.auth.claims.sub,
        owner: ref.ownerId,
        workout: ref.id,
        accept: parsed.data.accept,
      }))!;
      if (r.result === 'not_found') return notFound(reply);
      return { result: parsed.data.accept ? 'accepted' : 'declined' };
    });

    app.get('/v1/social/notifications', async (req) => {
      const r = (await store.call<{ items: (Omit<NotificationItem, 'actor'> & { actor: RawCard })[]; unread: number }>('social_notifications_of', {
        viewer: req.auth.claims.sub,
      }))!;
      return { items: r.items.filter((n) => n.actor).map((n) => ({ ...n, actor: card(n.actor), at: new Date(n.at).toISOString() })), unread: r.unread };
    });

    app.post('/v1/social/notifications/read', async (req, reply) => {
      const parsed = z.object({ ids: z.array(z.uuid()).max(SOCIAL_LIMITS.notificationsPage).optional() }).safeParse(req.body ?? {});
      if (!parsed.success) return bad(reply, 'ids must be a list');
      await store.call('social_mark_read', { viewer: req.auth.claims.sub, ids: parsed.data.ids ?? null });
      return { result: 'ok' };
    });

    // S14: weekly friends leaderboard, opt-in.
    app.get('/v1/social/leaderboard', async (req, reply): Promise<LeaderboardResponse | ApiError> => {
      const viewer = req.auth.claims.sub;
      const by = z.enum(LEADERBOARD_BY).safeParse((req.query as { by?: string }).by).data;
      if (!by) return bad(reply, `by must be one of ${LEADERBOARD_BY.join(', ')}`);
      const tz = tzOf(req.query);
      if (tz === null) return bad(reply, BAD_TZ);
      const start = weekStart(now(), tz);
      const raw = (await store.call<{ user: RawCard; workouts: RowSetJson[] }[]>('social_leaderboard', { viewer, since: start.toISOString() })) ?? [];
      // Everyone on one board is counted by one rule, the reader's own, so their row says what their own screens say.
      const counted = await store.counted(viewer);
      const rows = raw
        .map((r) => ({ user: card(r.user), ...weeklyTotals(r.workouts.map(workoutOf).filter((w): w is Workout => w != null), now(), tz, 1, counted)[0]! }))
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
      const r = parsed.data;
      const ok = await store.call<boolean>('social_report', {
        viewer,
        target: r.userId,
        item_kind: r.item?.kind ?? null,
        item_owner: r.item?.ownerId ?? null,
        item: r.item?.id ?? null,
        comment: r.commentId,
        p_reason: r.reason,
        p_note: r.note,
      });
      if (!ok) return notFound(reply);
      if (parsed.data.block) await store.call<boolean>('social_block', { viewer, other: parsed.data.userId });
      return { result: 'reported' };
    });

    const isAdmin = (uid: string) => admins.has(uid);

    app.get('/v1/admin/reports', async (req, reply) => {
      if (!isAdmin(req.auth.claims.sub)) return notFound(reply);
      const status = z.enum(REPORT_STATUSES).safeParse((req.query as { status?: string }).status).data;
      if (!status) return bad(reply, `status must be one of ${REPORT_STATUSES.join(', ')}`);
      const rows = (await store.call<RawReport[]>('social_admin_reports', { p_status: status })) ?? [];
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
      return (await store.call<boolean>('social_set_report_status', { p_id: req.params.id, p_status: parsed.data.status })) ? { status: parsed.data.status } : notFound(reply);
    });
  };
