/**
 * Friends, privacy and sharing (ADR 0029). Contracts for the API and the app, and the pure
 * functions both sides use, so the share preview on the phone is exactly what friends get.
 *
 * Rule of every read: a viewer sees an item when it is theirs, or neither blocked the other and
 * the item's audience allows them (`allows`). Friends see Friends items; any signed-in user sees
 * Everyone items, and only on a public account that isn't a minor's.
 */
import { z } from 'zod';
import { metric, type MetricId } from './metrics.ts';
import { perfMetric } from './performance.ts';
import { USERNAME_PATTERN } from './profile.ts';
import { metricIdSchema, workoutRecordSchema, type Workout, type WorkoutRecord } from './workout.ts';
import { setTypeIdSchema } from './set-types.ts';
import { setType } from './set-types.ts';

// ── limits ────────────────────────────────────────────────────────────────────

/** Every number the social feature enforces, in one place (design doc, decision 9). */
export const SOCIAL_LIMITS = {
  requestsPerDay: 30,
  pendingRequests: 100,
  requestExpiryDays: 30,
  searchResults: 20,
  searchMinChars: 2,
  captionMax: 280,
  commentMax: 500,
  bioMax: 160,
  feedPage: 30,
  /** At most one push per post per this many minutes for cheers and comments. */
  pushGroupMinutes: 60,
  companionsMax: 10,
  reportNoteMax: 500,
  adultAge: 18,
} as const;

// ── audiences and settings ────────────────────────────────────────────────────

export const AUDIENCES = ['only_me', 'friends', 'everyone'] as const;
export type Audience = (typeof AUDIENCES)[number];
export const audienceSchema = z.enum(AUDIENCES);
export const AUDIENCE_LABELS: Record<Audience, string> = { only_me: 'Only me', friends: 'Friends', everyone: 'Everyone' };

/** A workout's own audience: `default` follows the Workouts setting. */
export type WorkoutAudience = Workout['audience'];
export const WORKOUT_AUDIENCE_LABELS: Record<WorkoutAudience, string> = { default: 'Default', ...AUDIENCE_LABELS };

/** What each privacy row covers. Body data can't go beyond Friends; birth date is never shown. */
export const PRIVACY_KINDS = ['bio', 'workouts', 'records', 'achievements', 'stats', 'body', 'friends_list'] as const;
export type PrivacyKind = (typeof PRIVACY_KINDS)[number];
export const PRIVACY_KIND_LABELS: Record<PrivacyKind, string> = {
  bio: 'Bio',
  workouts: 'Workouts',
  records: 'PRs',
  achievements: 'Achievements',
  stats: 'Stats summary',
  body: 'Body weight, height, sex',
  friends_list: 'Friends list',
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
  audiences: { bio: 'everyone', workouts: 'friends', records: 'friends', achievements: 'friends', stats: 'only_me', body: 'only_me', friends_list: 'friends' },
  notify: { friend_request: true, friend_accept: true, cheer: true, comment: true, friend_record: false, tag: true, tag_accept: true },
};

/** PATCH /me/privacy: any part; nested objects merge. */
export const privacyPatchSchema = z
  .object({
    account: privacySettingsSchema.shape.account,
    discoverable: z.boolean(),
    allowCopy: z.boolean(),
    hideWeightsByDefault: z.boolean(),
    leaderboard: z.boolean(),
    audiences: privacySettingsSchema.shape.audiences.partial(),
    notify: privacySettingsSchema.shape.notify.partial(),
    bio: z.string().trim().max(SOCIAL_LIMITS.bioMax),
  })
  .partial();
export type PrivacyPatch = z.infer<typeof privacyPatchSchema>;

/** GET /me/privacy. `minor` comes from the birth date: under-18 accounts stay private (S5). */
export const myPrivacyResponseSchema = z.object({ settings: privacySettingsSchema, bio: z.string(), minor: z.boolean() });
export type MyPrivacyResponse = z.infer<typeof myPrivacyResponseSchema>;

/** Who is looking, relative to the owner. */
export type ViewerTier = 'self' | 'friend' | 'other';

/**
 * The audience that actually applies: Everyone counts as Friends while the account is private or
 * belongs to a minor, so going private takes effect without rewriting any setting.
 */
export function effectiveAudience(a: Audience, owner: { account: PrivacySettings['account']; minor: boolean }): Audience {
  return a === 'everyone' && (owner.account === 'private' || owner.minor) ? 'friends' : a;
}

export function allows(a: Audience, tier: ViewerTier): boolean {
  if (tier === 'self') return true;
  if (a === 'only_me') return false;
  return a === 'everyone' || tier === 'friend';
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
});
export const sharedExerciseSchema = z.object({
  id: z.string(),
  exerciseId: z.string(),
  name: z.string(),
  metrics: z.array(metricIdSchema),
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
  records: z.array(workoutRecordSchema),
  /** Weight columns were removed (S8). */
  weightsHidden: z.boolean(),
  /** Body-derived figures were removed (privacy model). */
  bodyFiguresHidden: z.boolean(),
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
  const hidden = (r: WorkoutRecord): boolean => {
    const def = perfMetric(r.kind);
    if (!def || !o.showRecords) return true;
    if (o.hideWeights && (isWeightColumn(def.unit) || def.usesBodyMass)) return true;
    return !o.showBody && def.usesBodyMass && o.bodyFraction(r.exerciseId) > 0;
  };
  const records = w.records.filter((r) => !hidden(r));
  return {
    id: w.id,
    name: w.name,
    startedAt: w.startedAt,
    endedAt: w.endedAt,
    note: o.includeNote && w.note.trim() ? w.note : null,
    exercises: w.exercises.map((e) => {
      const metrics = o.hideWeights ? e.metrics.filter((m) => !isWeightColumn(m)) : [...e.metrics];
      return {
        id: e.id,
        exerciseId: e.exerciseId,
        name: e.name,
        metrics: metrics.length ? metrics : [...e.metrics],
        sets: e.sets.map((s) => ({
          id: s.id,
          type: s.type,
          values: Object.fromEntries(Object.entries(s.values).filter(([m]) => metrics.includes(m as MetricId))),
          done: s.doneAt != null,
        })),
      };
    }),
    records,
    weightsHidden: o.hideWeights && w.exercises.some((e) => e.metrics.some(isWeightColumn)),
    bodyFiguresHidden: !o.showBody && o.showRecords && !o.hideWeights && records.length !== w.records.length,
    updatedAt: w.updatedAt,
  };
}

/** Cuts a copy down to what a set or exercise share points at. Null when that part is gone. */
export function scopeCopy(c: SharedWorkout, s: Pick<Share, 'kind' | 'exerciseInstanceId' | 'setId'>): SharedWorkout | null {
  if (s.kind === 'workout') return c;
  const ex = c.exercises.find((e) => e.id === s.exerciseInstanceId);
  if (!ex) return null;
  const sets = s.kind === 'set' ? ex.sets.filter((x) => x.id === s.setId) : ex.sets;
  if (!sets.length) return null;
  const keep = (r: WorkoutRecord) => r.exerciseInstanceId === ex.id && (s.kind === 'exercise' || r.setId === s.setId);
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
  const ordered = [...workouts].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  for (const w of ordered) {
    for (const r of w.records) {
      const def = perfMetric(r.kind);
      if (!def) continue;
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
export function weeklyTotals(workouts: readonly Pick<Workout, 'startedAt' | 'endedAt' | 'exercises'>[], now: Date, offsetMinutes: number, weeks: number): WeekTotals[] {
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
      for (const s of e.sets) {
        if (!s.doneAt || !setType(s.type).counts) continue;
        row.sets += 1;
        const load = (s.values.load ?? 0) + (s.values.added_load ?? 0);
        row.volumeKg += load * (s.values.reps ?? 0);
      }
    }
  }
  for (const r of out) r.volumeKg = Math.round(r.volumeKg * 10) / 10;
  return out;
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

export const bodyDataSchema = z.object({ bodyMassKg: z.number().nullable(), statureM: z.number().nullable(), sex: z.string().nullable() });

export const profileViewSchema = z.object({
  user: userCardSchema,
  account: z.enum(['private', 'public']),
  friendsCount: z.number().int(),
  bio: z.string().nullable(),
  /** False: a private account and not friends; only the header shows. */
  open: z.boolean(),
  can: z.object({ workouts: z.boolean(), records: z.boolean(), achievements: z.boolean(), stats: z.boolean(), body: z.boolean(), friendsList: z.boolean(), copy: z.boolean() }),
  body: bodyDataSchema.nullable(),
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
  /** Tag id, to accept or decline a tag (S11). */
  tagId: z.uuid().nullable(),
  /** Where that tag stands: answer it while pending. */
  tagStatus: z.enum(['pending', 'accepted', 'declined']).nullable().default(null),
  at: z.string(),
  read: z.boolean(),
});
export type NotificationItem = z.infer<typeof notificationItemSchema>;
export const notificationsResponseSchema = z.object({ items: z.array(notificationItemSchema), unread: z.number().int() });

export const pushTokenRequestSchema = z.object({ token: z.string().min(10).max(200), platform: z.enum(['android', 'ios']) });

export const leaderboardResponseSchema = z.object({
  weekStart: z.string(),
  rows: z.array(z.object({ user: userCardSchema, sessions: z.number().int(), sets: z.number().int(), volumeKg: z.number() })),
  /** The caller hasn't opted in: they see the board but aren't on it. */
  joined: z.boolean(),
});
export type LeaderboardResponse = z.infer<typeof leaderboardResponseSchema>;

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
  exercises: z.array(z.object({ id: z.uuid(), doc: z.unknown() })),
});

export const tagAnswerSchema = z.object({ accept: z.boolean() });

/** QR code and invite link payload (S12): swole://u/<username>. */
export const INVITE_PATH_PREFIX = 'u/';
export const inviteLink = (username: string) => `swole://${INVITE_PATH_PREFIX}${username}`;
export function parseInvite(raw: string): string | null {
  const path = raw.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/^\/+/, '');
  if (!path.startsWith(INVITE_PATH_PREFIX)) return null;
  const name = path.slice(INVITE_PATH_PREFIX.length).split(/[/?#]/)[0]!.toLowerCase();
  return USERNAME_PATTERN.test(name) ? name : null;
}
