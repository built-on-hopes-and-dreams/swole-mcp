/**
 * Friends, privacy and sharing (ADR 0029). Contracts for the API and the app, and the pure
 * functions both sides use, so the share preview on the phone is exactly what friends get.
 *
 * Rule of every read: a viewer sees an item when it is theirs, or neither blocked the other and
 * the item's audience allows them (`allows`). Friends see Friends items; any signed-in user sees
 * Everyone items, and only on a public account that isn't a minor's.
 */
import { sharedMediaSchema } from './workout-media.ts';
import { z } from 'zod';
import { metric, type MetricId } from './metrics.ts';
import { perfMetric } from './performance.ts';
import { USERNAME_PATTERN } from './profile.ts';
import { COMPANIONS_MAX, metricIdSchema, workoutRecordSchema, type Workout, type WorkoutRecord } from './workout.ts';
import { COUNTED_BY_DEFAULT, setCount, setTypeIdSchema, type CountedSets } from './set-types.ts';
import { customExerciseSchema } from './exercises.ts';
import { lengthOf } from './db/limits.ts';
import { compareInstants } from './db/time.ts';

// ── limits ────────────────────────────────────────────────────────────────────

/**
 * Every number the social feature enforces, in one place (design doc, decision 9). Lengths the
 * baseline writes as CHECKs are read from the introspected schema (build spec §9.5), never typed here.
 */
export const SOCIAL_LIMITS = {
  requestsPerDay: 30,
  pendingRequests: 100,
  requestExpiryDays: 30,
  searchResults: 20,
  searchMinChars: 2,
  captionMax: lengthOf('shares', 'caption').max,
  commentMax: lengthOf('comments', 'body').max,
  bioMax: lengthOf('privacy_settings', 'bio').max,
  feedPage: 30,
  /** At most one push per post per this many minutes for cheers and comments. */
  pushGroupMinutes: 60,
  /** Friends' diet and sleep summaries cover this many days up to today (lifestyle 2.12). */
  summaryDays: 28,
  companionsMax: COMPANIONS_MAX,
  reportNoteMax: lengthOf('reports', 'note').max,
  /** Notifications listed at once, and ids marked read in one call. */
  notificationsPage: 100,
  /** Reports listed at once in the admin queue. */
  adminReportsPage: 200,
  /** Weeks in a profile's stats summary. */
  statsWeeks: 8,
  /** Longest search text sent to the database (a username is at most 30). */
  searchMaxChars: 40,
} as const;

// ── audiences and settings ────────────────────────────────────────────────────

export const AUDIENCES = ['only_me', 'friends', 'everyone'] as const;
export type Audience = (typeof AUDIENCES)[number];
export const audienceSchema = z.enum(AUDIENCES);
export const AUDIENCE_LABELS: Record<Audience, string> = { only_me: 'Only me', friends: 'Friends', everyone: 'Everyone' };

/** A workout's own audience: `default` follows the Workouts setting. */
export type WorkoutAudience = Workout['audience'];

/** What each privacy row covers. Body data can't go beyond Friends; birth date is never shown. */
export const PRIVACY_KINDS = ['bio', 'workouts', 'records', 'achievements', 'stats', 'body', 'friends_list', 'diet', 'sleep'] as const;
export type PrivacyKind = (typeof PRIVACY_KINDS)[number];
export const PRIVACY_KIND_LABELS: Record<PrivacyKind, string> = {
  bio: 'Bio',
  workouts: 'Workouts',
  records: 'PRs',
  achievements: 'Achievements',
  stats: 'Stats summary',
  body: 'Body weight, height, sex',
  friends_list: 'Friends list',
  diet: 'Diet summary',
  sleep: 'Sleep summary',
};
/** Audiences a kind may take. */
export const PRIVACY_KIND_AUDIENCES: Record<PrivacyKind, readonly Audience[]> = {
  bio: AUDIENCES,
  workouts: AUDIENCES,
  records: AUDIENCES,
  achievements: AUDIENCES,
  stats: AUDIENCES,
  body: ['only_me', 'friends'],
  friends_list: ['only_me', 'friends'],
  diet: ['only_me', 'friends'],
  sleep: ['only_me', 'friends'],
};

/** Social notification kinds; each can be switched off for push (S15). The in-app list keeps them all. */
export const SOCIAL_NOTIFICATION_KINDS = ['friend_request', 'friend_accept', 'cheer', 'comment', 'friend_record', 'tag', 'tag_accept'] as const;
export type SocialNotificationKind = (typeof SOCIAL_NOTIFICATION_KINDS)[number];
export const SOCIAL_NOTIFICATION_LABELS: Record<SocialNotificationKind, string> = {
  friend_request: 'Friend requests',
  friend_accept: 'Accepted requests',
  cheer: 'Cheers on your posts',
  comment: 'Comments on your posts',
  friend_record: "Friends' new PRs",
  tag: 'Tagged in a workout',
  tag_accept: 'Tags accepted',
};

const audiencesShape = Object.fromEntries(
  PRIVACY_KINDS.map((k) => [k, z.enum(PRIVACY_KIND_AUDIENCES[k] as [Audience, ...Audience[]])]),
) as { [K in PrivacyKind]: z.ZodEnum<{ [A in Audience]: A }> };

export const privacySettingsSchema = z.object({
  account: z.enum(['private', 'public']),
  /** Shown in search (S6). Off: found only by exact username, a QR code or an invite link. */
  discoverable: z.boolean(),
  /** Friends may copy a workout of yours as their own template (S9). */
  allowCopy: z.boolean(),
  /** New shares start with weights hidden (S8). */
  hideWeightsByDefault: z.boolean(),
  /** Take part in the weekly friends leaderboard (S14). */
  leaderboard: z.boolean(),
  audiences: z.object(audiencesShape),
  /** Push per kind (S15). */
  notify: z.object(Object.fromEntries(SOCIAL_NOTIFICATION_KINDS.map((k) => [k, z.boolean()])) as { [K in SocialNotificationKind]: z.ZodBoolean }),
});
export type PrivacySettings = z.infer<typeof privacySettingsSchema>;

export const DEFAULT_PRIVACY: PrivacySettings = {
  account: 'private',
  discoverable: true,
  allowCopy: true,
  hideWeightsByDefault: false,
  leaderboard: false,
  audiences: { bio: 'everyone', workouts: 'friends', records: 'friends', achievements: 'friends', stats: 'only_me', body: 'only_me', friends_list: 'friends', diet: 'only_me', sleep: 'only_me' },
  notify: { friend_request: true, friend_accept: true, cheer: true, comment: true, friend_record: false, tag: true, tag_accept: true },
};

/** GET /v1/social/me. `minor` is the server's one rule (app.is_minor_on: under 18, or no birth date yet): under-18 accounts stay private (S5). The phone reads it here, never works it out. */
export const myPrivacyResponseSchema = z.object({ settings: privacySettingsSchema, bio: z.string(), minor: z.boolean() });
export type MyPrivacyResponse = z.infer<typeof myPrivacyResponseSchema>;

/** Who is looking, relative to the owner. */
export type ViewerTier = 'self' | 'friend' | 'other';
/** Every tier the privacy rule knows: a block on either side hides everything. */
export const VIEWER_TIERS = ['self', 'friend', 'other', 'blocked'] as const;
export type RuleTier = (typeof VIEWER_TIERS)[number];
export const ACCOUNT_VISIBILITIES = ['private', 'public'] as const;
export type AccountVisibility = (typeof ACCOUNT_VISIBILITIES)[number];

/**
 * The privacy rule, written once (ADR 0050). Everyone counts as Friends while the account is private
 * or belongs to a minor, so going private takes effect without rewriting any setting. Evaluated for
 * every combination into `app.audience_rules` and `AUDIENCE_RULES` (`npm run db:lookups`); SQL only
 * looks the answer up.
 */
export function audienceAllows(a: Audience, tier: RuleTier, account: AccountVisibility, minor: boolean): boolean {
  if (tier === 'self') return true;
  if (tier === 'blocked') return false;
  const eff = a === 'everyone' && (account === 'private' || minor) ? 'friends' : a;
  if (eff === 'only_me') return false;
  return eff === 'everyone' || tier === 'friend';
}

/** The audience that actually applies (a thin wrapper over `audienceAllows`'s first step). */
export function effectiveAudience(a: Audience, owner: { account: PrivacySettings['account']; minor: boolean }): Audience {
  if (a !== 'everyone') return a;
  return audienceAllows(a, 'other', owner.account, owner.minor) ? 'everyone' : 'friends';
}

/** Whether a viewer of this tier may see an audience that already applies (`effectiveAudience`). */
export function allows(a: Audience, tier: ViewerTier): boolean {
  return audienceAllows(a, tier, 'public', false);
}

/** A workout's audience after its own override. */
export function workoutAudience(w: Pick<Workout, 'audience'>, s: PrivacySettings): Audience {
  return w.audience === 'default' ? s.audiences.workouts : w.audience;
}

// ── shares (synced entity, ADR 0008) ─────────────────────────────────────────

export const SHARE_KINDS = ['set', 'exercise', 'workout'] as const;
export type ShareKind = (typeof SHARE_KINDS)[number];

/**
 * A post pointing at the owner's own workout. It follows the workout: an edit updates it and a
 * deleted workout takes it down (design decision 2).
 */
export const shareSchema = z
  .object({
    id: z.uuid(),
    kind: z.enum(SHARE_KINDS),
    workoutId: z.uuid(),
    exerciseInstanceId: z.uuid().nullable().default(null),
    setId: z.uuid().nullable().default(null),
    caption: z.string().trim().max(SOCIAL_LIMITS.captionMax).default(''),
    audience: z.enum(['friends', 'everyone']),
    includeNote: z.boolean().default(false),
    hideWeights: z.boolean().default(false),
    /** shareContentKey of the workout when shared: a different key now reads as "edited". */
    contentKey: z.string().max(40).default(''),
    createdAt: z.iso.datetime({ offset: true }),
    updatedAt: z.iso.datetime({ offset: true }),
  })
  .refine((s) => (s.kind === 'workout') === (s.exerciseInstanceId == null), { message: 'Only a set or an exercise share names an exercise', path: ['exerciseInstanceId'] })
  .refine((s) => (s.kind === 'set') === (s.setId != null), { message: 'Only a set share names a set', path: ['setId'] });
export type Share = z.infer<typeof shareSchema>;

// ── the copy other people read ───────────────────────────────────────────────

export const sharedSetSchema = z.object({
  id: z.string(),
  type: setTypeIdSchema,
  values: z.partialRecord(metricIdSchema, z.number().finite()),
  done: z.boolean(),
  /** Its place in its superset; left out outside one. */
  turn: z.string().optional(),
});
export const sharedExerciseSchema = z.object({
  id: z.string(),
  exerciseId: z.string(),
  name: z.string(),
  metrics: z.array(metricIdSchema),
  /** Left out for an exercise by itself. */
  supersetId: z.string().optional(),
  sets: z.array(sharedSetSchema),
});
export const sharedWorkoutSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  /** Only when the owner chose to include it on this share. */
  note: z.string().nullable(),
  exercises: z.array(sharedExerciseSchema),
  /** The medals the owner earned; value is null where it carries body weight the viewer may not see. */
  records: z.array(workoutRecordSchema.extend({ value: z.number().finite().nullable() })),
  /** Weight columns were removed (S8). */
  weightsHidden: z.boolean(),
  /** Body-derived figures were removed (privacy model). */
  bodyFiguresHidden: z.boolean(),
  /** The set types its owner counts, so everyone reads the totals the owner does (ADR 0068). */
  counted: z.array(setTypeIdSchema),
  updatedAt: z.string(),
});
export type SharedWorkout = z.infer<typeof sharedWorkoutSchema>;

export interface CopyOptions {
  includeNote: boolean;
  hideWeights: boolean;
  /** The viewer may see the owner's body data. */
  showBody: boolean;
  /** The viewer may see the owner's records (their Records audience). */
  showRecords: boolean;
  /** Share of body mass the exercise lifts (0 for an unknown exercise). */
  bodyFraction: (exerciseId: string) => number;
  /** The set types the owner counts. */
  counted: CountedSets;
}

const isWeightColumn = (m: MetricId) => metric(m).quantity === 'load';

/**
 * The owner's workout as someone else may see it. Always drops the weigh-in, exercise and set
 * notes and per-column units (the viewer reads values in their own units, S16). Keeps the workout
 * note only on request; drops weight columns and weight records when weights are hidden; drops
 * body-derived figures (e1RM, set and session volume) on bodyweight exercises unless body data is
 * visible to this viewer.
 */
export function viewerCopy(w: Workout, o: CopyOptions): SharedWorkout {
  // Weight medals go with the weight columns; a body-derived figure keeps its medal and loses its number.
  const dropped = (r: WorkoutRecord): boolean => {
    const def = perfMetric(r.kind);
    return !def || !o.showRecords || (o.hideWeights && (isWeightColumn(def.unit) || def.usesBodyMass));
  };
  const masked = (r: WorkoutRecord): boolean => !o.showBody && !!perfMetric(r.kind)?.usesBodyMass && o.bodyFraction(r.exerciseId) > 0;
  const records = w.records.filter((r) => !dropped(r)).map((r) => (masked(r) ? { ...r, value: null } : r));
  return {
    id: w.id,
    name: w.name,
    startedAt: w.startedAt,
    endedAt: w.endedAt,
    note: o.includeNote && w.note.trim() ? w.note : null,
    exercises: w.exercises.map((e) => {
      // A weight-only exercise keeps no columns at all: its sets show as done, without numbers.
      const metrics = o.hideWeights ? e.metrics.filter((m) => !isWeightColumn(m)) : [...e.metrics];
      return {
        id: e.id,
        exerciseId: e.exerciseId,
        name: e.name,
        metrics,
        ...(e.supersetId ? { supersetId: e.supersetId } : {}),
        sets: e.sets.map((s) => ({
          id: s.id,
          type: s.type,
          values: Object.fromEntries(Object.entries(s.values).filter(([m]) => metrics.includes(m as MetricId))),
          done: s.doneAt != null,
          ...(s.turn ? { turn: s.turn } : {}),
        })),
      };
    }),
    records,
    weightsHidden: o.hideWeights && w.exercises.some((e) => e.metrics.some(isWeightColumn)),
    bodyFiguresHidden: records.some((r) => r.value == null),
    counted: [...o.counted],
    updatedAt: w.updatedAt,
  };
}

/**
 * What a share's "edited" mark compares: the share as friends see it, through the same viewerCopy
 * and scopeCopy (with the share's own note and hide-weights choices, and everything else visible).
 * Audience, tags, timestamps, hidden weights and the parts the share leaves out don't count, so
 * changing any of them never marks it edited.
 */
export function shareContentKey(w: Workout, share: Pick<Share, 'kind' | 'exerciseInstanceId' | 'setId' | 'includeNote' | 'hideWeights'>): string {
  const copy = viewerCopy(w, { includeNote: share.kind === 'workout' && share.includeNote, hideWeights: share.hideWeights, showBody: true, showRecords: true, bodyFraction: () => 0, counted: COUNTED_BY_DEFAULT });
  const part = scopeCopy(copy, share);
  if (!part) return '';
  const content = JSON.stringify([part.name, part.note, part.exercises, part.records]);
  // FNV-1a, 32-bit: a change detector, not a security check.
  let h = 0x811c9dc5;
  for (let i = 0; i < content.length; i++) {
    h ^= content.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Cuts a copy down to what a set or exercise share points at. Null when that part is gone. */
type Scopable = { exercises: readonly { id: string; sets: readonly { id: string }[] }[]; records: readonly { exerciseInstanceId: string; setId: string | null }[] };
export function scopeCopy<C extends Scopable>(c: C, s: Pick<Share, 'kind' | 'exerciseInstanceId' | 'setId'>): C | null {
  if (s.kind === 'workout') return c;
  const ex = c.exercises.find((e) => e.id === s.exerciseInstanceId);
  if (!ex) return null;
  const sets = s.kind === 'set' ? ex.sets.filter((x) => x.id === s.setId) : ex.sets;
  if (!sets.length) return null;
  const keep = (r: C['records'][number]) => r.exerciseInstanceId === ex.id && (s.kind === 'exercise' || r.setId === s.setId);
  return { ...c, exercises: [{ ...ex, sets }], records: c.records.filter(keep) };
}

// ── derived views ─────────────────────────────────────────────────────────────

export const recordBestSchema = z.object({
  exerciseId: z.string(),
  exerciseName: z.string(),
  kind: z.string(),
  value: z.number(),
  workoutId: z.uuid(),
  at: z.string(),
});
export type RecordBest = z.infer<typeof recordBestSchema>;

/**
 * Best value per (exercise, kind) across the records of visible workouts (records are events,
 * ADR 0024: the best value ever is the best event). Ties keep the earliest.
 */
export function recordsBoard(workouts: readonly SharedWorkout[]): RecordBest[] {
  const best = new Map<string, RecordBest>();
  const ordered = [...workouts].sort((a, b) => compareInstants(a.startedAt, b.startedAt));
  for (const w of ordered) {
    for (const r of w.records) {
      const def = perfMetric(r.kind);
      if (!def || r.value == null) continue;
      const key = `${r.exerciseId}|${r.kind}`;
      const cur = best.get(key);
      const better = !cur || (def.better === 'higher' ? r.value > cur.value : r.value < cur.value);
      if (better) {
        const name = w.exercises.find((e) => e.id === r.exerciseInstanceId)?.name ?? r.exerciseId;
        best.set(key, { exerciseId: r.exerciseId, exerciseName: name, kind: r.kind, value: r.value, workoutId: w.id, at: w.startedAt });
      }
    }
  }
  return [...best.values()].sort((a, b) => a.exerciseName.localeCompare(b.exerciseName) || a.kind.localeCompare(b.kind));
}

/** A PR event on one exercise: what was set, and when. */
export type RecordEvent = { kind: string; value: number; at: string };

/**
 * Every PR set on one exercise across the copies, oldest first (S10's charts). A figure the viewer
 * may not see (value null) has no point to draw, so it is left out.
 */
export function recordEvents(workouts: readonly SharedWorkout[], exerciseId: string): RecordEvent[] {
  return workouts
    .flatMap((w) => w.records.flatMap((r) => (r.exerciseId === exerciseId && r.value != null ? [{ kind: r.kind, value: r.value, at: w.startedAt }] : [])))
    .sort((a, b) => compareInstants(a.at, b.at));
}

/** Monday 00:00 of the week holding `at`, in a fixed UTC offset (minutes east). */
export function weekStart(at: Date, offsetMinutes: number): Date {
  const local = new Date(at.getTime() + offsetMinutes * 60_000);
  const day = (local.getUTCDay() + 6) % 7;
  const start = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - day);
  return new Date(start - offsetMinutes * 60_000);
}

export const weekTotalsSchema = z.object({
  weekStart: z.string(),
  sessions: z.number().int(),
  sets: z.number().int(),
  /** Logged weight × reps of counting sets, kg. No body mass, so it never reveals body weight. */
  volumeKg: z.number(),
});
export type WeekTotals = z.infer<typeof weekTotalsSchema>;

/** Sessions, counting sets and logged-weight volume per week, newest first, `weeks` long. */
export function weeklyTotals(workouts: readonly Pick<Workout, 'startedAt' | 'endedAt' | 'exercises'>[], now: Date, offsetMinutes: number, weeks: number, counted: CountedSets): WeekTotals[] {
  const first = weekStart(now, offsetMinutes);
  const out: WeekTotals[] = Array.from({ length: weeks }, (_, i) => ({
    weekStart: new Date(first.getTime() - i * 7 * 86_400_000).toISOString(),
    sessions: 0,
    sets: 0,
    volumeKg: 0,
  }));
  for (const w of workouts) {
    if (!w.endedAt) continue;
    const i = Math.round((first.getTime() - weekStart(new Date(w.startedAt), offsetMinutes).getTime()) / (7 * 86_400_000));
    const row = out[i];
    if (!row) continue;
    row.sessions += 1;
    for (const e of w.exercises) {
      const sets = e.sets.filter((s) => s.doneAt && counted.has(s.type));
      row.sets += setCount(sets);
      for (const s of sets) {
        const load = (s.values.load ?? 0) + (s.values.added_load ?? 0);
        row.volumeKg += load * (s.values.reps ?? 0);
      }
    }
  }
  for (const r of out) r.volumeKg = Math.round(r.volumeKg * 10) / 10;
  return out;
}

/** The totals of the week `now` lies in, by its date and never by its place in the list; null when the list doesn't reach it. */
export function weekOf(weeks: readonly WeekTotals[], now: Date, offsetMinutes: number): WeekTotals | null {
  const start = weekStart(now, offsetMinutes).getTime();
  return weeks.find((w) => Date.parse(w.weekStart) === start) ?? null;
}

// ── API contracts ─────────────────────────────────────────────────────────────

export const RELATIONSHIPS = ['self', 'friends', 'requested', 'incoming', 'none'] as const;
export type Relationship = (typeof RELATIONSHIPS)[number];

export const userCardSchema = z.object({
  id: z.uuid(),
  username: z.string(),
  displayName: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  relationship: z.enum(RELATIONSHIPS),
  /** The open request between you: theirs to accept or decline (incoming), or yours to cancel (requested). */
  requestId: z.uuid().nullable(),
});
export type UserCard = z.infer<typeof userCardSchema>;

export const searchResponseSchema = z.object({ users: z.array(userCardSchema) });

/**
 * A friend's diet over SOCIAL_LIMITS.summaryDays (lifestyle 2.12; computed by social-lifestyle.ts):
 * days logged and the average protein of those days, "at least" when some entries state no protein.
 */
export const dietSummarySchema = z.object({ days: z.number().int(), daysLogged: z.number().int(), proteinAvgG: z.number().nullable(), proteinAtLeast: z.boolean() });
export type DietSummary = z.infer<typeof dietSummarySchema>;
/**
 * A friend's sleep over SOCIAL_LIMITS.summaryDays: days with sleep, the average daily total sleep (s;
 * "up to" when a hand-entered night gave no awake time) and regularity (the circular SD of the sleep
 * midpoint, min), as their own sleep screen shows them.
 */
export const sleepSummarySchema = z.object({ days: z.number().int(), nights: z.number().int(), avgTotalSleepS: z.number().nullable(), upTo: z.boolean(), midpointSdMin: z.number().nullable() });
export type SleepSummary = z.infer<typeof sleepSummarySchema>;
/**
 * A friend's weight trend (lifestyle 2.12: "body → trend direction and rate"): the direction of the
 * rate over the owner's rate window (down or up when its 80% range is all on one side of zero, else
 * steady), and the rate in kg/week unless the owner hides numbers (X-6: the direction stays).
 */
export const bodySummarySchema = z.object({ windowDays: z.number().int(), weighInDays: z.number().int(), direction: z.enum(['down', 'steady', 'up']).nullable(), rateKgPerWeek: z.number().nullable() });
export type BodySummary = z.infer<typeof bodySummarySchema>;

export const bodyDataSchema = z.object({ bodyMassKg: z.number().nullable(), statureM: z.number().nullable(), sex: z.string().nullable() });

export const profileViewSchema = z.object({
  user: userCardSchema,
  account: z.enum(['private', 'public']),
  friendsCount: z.number().int(),
  bio: z.string().nullable(),
  /** False: a private account and not friends; only the header shows. */
  open: z.boolean(),
  can: z.object({ workouts: z.boolean(), records: z.boolean(), achievements: z.boolean(), stats: z.boolean(), body: z.boolean(), friendsList: z.boolean(), diet: z.boolean(), sleep: z.boolean(), copy: z.boolean() }),
  body: bodyDataSchema.nullable(),
  diet: dietSummarySchema.nullable(),
  sleep: sleepSummarySchema.nullable(),
  bodyTrend: bodySummarySchema.nullable(),
  stats: z.array(weekTotalsSchema).nullable(),
  muted: z.boolean(),
});
export type ProfileView = z.infer<typeof profileViewSchema>;

/** What a reaction or comment hangs on: a share, or a workout shown on a profile or the feed. */
export const itemRefSchema = z.object({ kind: z.enum(['share', 'workout']), ownerId: z.uuid(), id: z.uuid() });
export type ItemRef = z.infer<typeof itemRefSchema>;
export const itemKey = (r: ItemRef) => `${r.kind}.${r.ownerId}.${r.id}`;
export function parseItemKey(key: string): ItemRef | null {
  const [kind, ownerId, id] = key.split('.');
  return itemRefSchema.safeParse({ kind, ownerId, id }).data ?? null;
}

export const feedItemSchema = z.object({
  key: z.string(),
  ref: itemRefSchema,
  owner: userCardSchema,
  at: z.string(),
  share: z.object({ kind: z.enum(SHARE_KINDS), caption: z.string() }).nullable(),
  workout: sharedWorkoutSchema,
  /** The workout changed after it was shared. */
  edited: z.boolean(),
  /** Friends tagged on this workout who accepted (S11). */
  companions: z.array(userCardSchema),
  cheers: z.number().int(),
  cheered: z.boolean(),
  comments: z.number().int(),
  /** The owner's photos and videos of what this item shows, oldest first, that this viewer may see. */
  media: z.array(sharedMediaSchema),
});
export type FeedItem = z.infer<typeof feedItemSchema>;

export const feedPageSchema = z.object({ items: z.array(feedItemSchema), cursor: z.string().nullable() });
export type FeedPage = z.infer<typeof feedPageSchema>;

export const recordsResponseSchema = z.object({ records: z.array(recordBestSchema) });
export const achievementsResponseSchema = z.object({ achievements: z.array(z.object({ id: z.string(), title: z.string(), at: z.string() })) });

export const requestsResponseSchema = z.object({
  incoming: z.array(z.object({ id: z.uuid(), from: userCardSchema, at: z.string() })),
  sent: z.array(z.object({ id: z.uuid(), to: userCardSchema, at: z.string() })),
});
export type RequestsResponse = z.infer<typeof requestsResponseSchema>;

/** What muting a friend answers: how they are now. */
export const muteResponseSchema = z.object({ muted: z.boolean() });
export type MuteResponse = z.infer<typeof muteResponseSchema>;
export const friendsResponseSchema = z.object({ friends: z.array(userCardSchema.extend({ muted: z.boolean() })) });
export const blocksResponseSchema = z.object({ blocked: z.array(userCardSchema.omit({ relationship: true, requestId: true }).extend({ at: z.string() })) });

export const commentSchema = z.object({ id: z.uuid(), author: userCardSchema, body: z.string(), at: z.string(), mine: z.boolean() });
export type Comment = z.infer<typeof commentSchema>;
export const commentsResponseSchema = z.object({ comments: z.array(commentSchema) });
export const commentRequestSchema = z.object({ body: z.string().trim().min(1).max(SOCIAL_LIMITS.commentMax) });

export const REPORT_REASONS = ['spam', 'harassment', 'inappropriate', 'impersonation', 'other'] as const;
export const REPORT_REASON_LABELS: Record<(typeof REPORT_REASONS)[number], string> = {
  spam: 'Spam',
  harassment: 'Harassment or bullying',
  inappropriate: 'Inappropriate content',
  impersonation: 'Pretending to be someone',
  other: 'Something else',
};
export const reportRequestSchema = z.object({
  userId: z.uuid(),
  item: itemRefSchema.nullable().default(null),
  commentId: z.uuid().nullable().default(null),
  reason: z.enum(REPORT_REASONS),
  note: z.string().trim().max(SOCIAL_LIMITS.reportNoteMax).default(''),
  /** Also block them. */
  block: z.boolean().default(false),
});
export type ReportRequest = z.infer<typeof reportRequestSchema>;

export const REPORT_STATUSES = ['open', 'actioned', 'dismissed'] as const;
export const adminReportSchema = z.object({
  id: z.uuid(),
  reporter: userCardSchema,
  target: userCardSchema,
  item: itemRefSchema.nullable(),
  commentId: z.uuid().nullable(),
  comment: z.string().nullable(),
  reason: z.enum(REPORT_REASONS),
  note: z.string(),
  status: z.enum(REPORT_STATUSES),
  at: z.string(),
});
export type AdminReport = z.infer<typeof adminReportSchema>;
export const adminReportsResponseSchema = z.object({ reports: z.array(adminReportSchema) });

export const notificationItemSchema = z.object({
  id: z.uuid(),
  kind: z.enum(SOCIAL_NOTIFICATION_KINDS),
  actor: userCardSchema,
  /** Item key for cheers, comments, PRs and tags; null for requests. */
  item: z.string().nullable(),
  /** For a tag: where it stands (answer it with POST /v1/social/tags/<item> while pending). */
  tagStatus: z.enum(['pending', 'accepted', 'declined']).nullable().default(null),
  at: z.string(),
  read: z.boolean(),
});
export type NotificationItem = z.infer<typeof notificationItemSchema>;
export const notificationsResponseSchema = z.object({ items: z.array(notificationItemSchema), unread: z.number().int() });
export type NotificationsResponse = z.infer<typeof notificationsResponseSchema>;

export const leaderboardResponseSchema = z.object({
  weekStart: z.string(),
  rows: z.array(z.object({ user: userCardSchema, sessions: z.number().int(), sets: z.number().int(), volumeKg: z.number() })),
  /** The caller hasn't opted in: they see the board but aren't on it. */
  joined: z.boolean(),
});
export type LeaderboardResponse = z.infer<typeof leaderboardResponseSchema>;
/** S14: rank by sessions or by volume (`?by=`). */
export const LEADERBOARD_BY = ['sessions', 'volume'] as const;
export type LeaderboardBy = (typeof LEADERBOARD_BY)[number];
type BoardFigures = Pick<LeaderboardResponse['rows'][number], 'sessions' | 'sets' | 'volumeKg'>;
/** S14: the chosen figure first; the other two break ties. */
export const LEADERBOARD_ORDER: Record<LeaderboardBy, (a: BoardFigures, b: BoardFigures) => number> = {
  sessions: (a, b) => b.sessions - a.sessions || b.sets - a.sets || b.volumeKg - a.volumeKg,
  volume: (a, b) => b.volumeKg - a.volumeKg || b.sessions - a.sessions || b.sets - a.sets,
};
/** Each row's place on a board already in that order: rows alike in every figure share one, and the next counts on from them (1, 1, 3). */
export function placesOf(rows: readonly BoardFigures[], by: LeaderboardBy): number[] {
  const places: number[] = [];
  rows.forEach((r, i) => places.push(i > 0 && LEADERBOARD_ORDER[by](rows[i - 1]!, r) === 0 ? places[i - 1]! : i + 1));
  return places;
}
export const LEADERBOARD_BY_LABELS: Record<LeaderboardBy, string> = { sessions: 'Sessions', volume: 'Volume' };

/** S7: see your own profile as a friend or as the public would (`?as=`). */
export const VIEW_AS = ['friend', 'public'] as const;
export type ViewAs = (typeof VIEW_AS)[number];
export const VIEW_AS_LABELS: Record<ViewAs, string> = { friend: 'As a friend', public: 'As the public' };
/**
 * The stand-in viewer ids an S7 preview reads with. Never real users; the SQL returns the same ids
 * from social_preview_friend() and social_preview_public() (a test checks they match).
 */
export const PREVIEW_VIEWER: Record<ViewAs, string> = { friend: '00000000-0000-0000-0000-00000000f001', public: '00000000-0000-0000-0000-000000000000' };

export const cheerersResponseSchema = z.object({ users: z.array(userCardSchema) });

/** A friend's visible PRs for one exercise and their record events over time (S10). */
export const compareResponseSchema = z.object({
  friend: userCardSchema,
  records: z.array(recordBestSchema),
  events: z.array(z.object({ kind: z.string(), value: z.number(), at: z.string() })),
});

/** S9: a friend's workout to copy, with the facts of their own exercises in it. */
export const copySourceSchema = z.object({
  workout: sharedWorkoutSchema,
  /** The owner's own exercises used in the workout, as they are now (catalogue ones are omitted). */
  exercises: z.array(customExerciseSchema),
});
export type CopySource = z.infer<typeof copySourceSchema>;

export const tagAnswerSchema = z.object({ accept: z.boolean() });

/**
 * Where invite links live (ADR 0111): Swole's own web address once it has one, such as `https://swole.example`. Until then null:
 * they are on the API's address. Links already shared stay on the old address, which sends them on to this one.
 */
export const INVITE_SITE: string | null = null;

/** The page of someone's invite, on Swole's site or the API's address (S12). It says who invited you, opens the app, or gets it. */
export const INVITE_PATH_PREFIX = 'u/';
export const inviteLink = (username: string, apiUrl: string, site: string | null = INVITE_SITE) => `${site ?? apiUrl}/${INVITE_PATH_PREFIX}${username}`;
/** The same profile straight in the app: what the page's button and the QR code hold. */
export const inviteAppLink = (username: string) => `swole://${INVITE_PATH_PREFIX}${username}`;

/** Whose invite a link is: the app's own kind, a path inside the app, or a page on one of our addresses. Null for anything else. */
export function parseInvite(raw: string, apiUrl: string, site: string | null = INVITE_SITE): string | null {
  const link = raw.trim();
  const ours = ['swole://', `${apiUrl}/`, ...(site ? [`${site}/`] : []), '/', ''].find((start) => link.toLowerCase().startsWith(`${start}${INVITE_PATH_PREFIX}`.toLowerCase()));
  if (ours === undefined) return null;
  const name = link.slice(ours.length + INVITE_PATH_PREFIX.length).split(/[/?#]/)[0]!.toLowerCase();
  return USERNAME_PATTERN.test(name) ? name : null;
}
