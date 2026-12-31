// Friends, privacy and sharing on Postgres (ADR 0029, build spec §9): every read of another person's
// data is an app.social_* security-definer function that takes the verified viewer and asks
// app.can_view; the API's role may call nothing else there. The viewer's own privacy is their own
// rows, read under RLS. Rows come back as the generated codecs read them and become domain objects
// through the aggregates (viewer copies are made in TypeScript, packages/shared social.ts).
import { randomUUID } from 'node:crypto';
import {
  AGGREGATES,
  countedFor,
  countedSetTypes,
  setCountsOf,
  type CountedSets,
  SOCIAL_LIMITS,
  type Exercise,
  type FoodEntry,
  type FoodRevision,
  type SleepSession,
  type BodyMeasurement,
  type WeighIn,
  weighInOf,
  revisionOf,
  type PrivacySettings,
  type RowTable,
  type Share,
  type Workout,
} from '@swole/shared';
import type { Db } from '../db/client.js';
import { PgTx } from '../db/pg-tx.js';
import { appActor, readUnit } from '../db/unit.js';
import { toWire } from '../db/wire.js';
import { RECEIPTS_AFTER_S, type PushClaim } from './push.js';

/** Argument types of the social functions, by name (named-argument calls). */
const ARG_TYPES: Record<string, string> = {
  viewer: 'uuid', owner: 'uuid', uid: 'uuid', other: 'uuid', profile_owner: 'uuid', item: 'uuid', cheerer: 'uuid', request_id: 'uuid',
  comment_id: 'uuid', workout: 'uuid', target: 'uuid', item_owner: 'uuid', comment: 'uuid', p_id: 'uuid', only_id: 'uuid',
  data_kind: 'text', from_day: 'date', to_day: 'date',
  q: 'text', uname: 'text', item_kind: 'text', body: 'text', p_status: 'text', p_reason: 'text', p_note: 'text', only_kind: 'text', before_key: 'text',
  before_at: 'timestamptz', since: 'timestamptz',
  accept: 'boolean', cheer: 'boolean', muted: 'boolean',
  ids: 'uuid[]', exercise_ids: 'text[]',
  recipient: 'uuid', actor: 'uuid', p_kind: 'text', p_item_owner: 'uuid', p_share: 'uuid', p_workout: 'uuid', p_companion: 'uuid',
};

/** The functions that take the limits (`lim`). */
const WITH_LIMITS = new Set([
  'social_card', 'social_search', 'social_profile', 'social_request', 'social_answer_request', 'social_lists', 'social_friends_of', 'social_items',
  'social_item', 'social_leaderboard', 'social_cheer', 'social_cheerers', 'social_comments', 'social_comment', 'social_notifications_of',
  'social_admin_reports',
]);

export type SocialFn =
  | 'social_card'
  | 'social_search'
  | 'social_profile'
  | 'social_request'
  | 'social_answer_request'
  | 'social_cancel_request'
  | 'social_remove_friend'
  | 'social_mute'
  | 'social_block'
  | 'social_unblock'
  | 'social_lists'
  | 'social_friends_of'
  | 'social_items'
  | 'social_item'
  | 'social_record_workouts'
  | 'social_stat_workouts'
  | 'social_lifestyle_rows'
  | 'social_leaderboard'
  | 'social_copy_source'
  | 'social_body_fractions'
  | 'social_view_flags'
  | 'social_cheer'
  | 'social_cheerers'
  | 'social_remove_cheer'
  | 'social_comments'
  | 'social_comment'
  | 'social_delete_comment'
  | 'social_after_workout'
  | 'social_notify'
  | 'social_answer_tag'
  | 'social_notifications_of'
  | 'social_mark_read'
  | 'social_report'
  | 'social_admin_reports'
  | 'social_set_report_status';

export interface SocialStore {
  /** Calls one app.social_* function with named arguments (the limits added); null when it returns null. */
  call<T>(fn: SocialFn, args: Record<string, unknown>): Promise<T | null>;
  /** The viewer's own privacy settings and bio, and whether they are under 18 (S5). */
  mine(userId: string): Promise<{ settings: PrivacySettings; bio: string; minor: boolean }>;
  /** The set types this person counts. */
  counted(userId: string): Promise<CountedSets>;
  dropPushTokens(tokens: string[]): Promise<void>;
  /** The pushes these notifications still owe (app.social_due_pushes), read only. */
  duePushes(ids: string[]): Promise<PushClaim[]>;
  /** Marks these notifications pushed (app.social_mark_pushed), once their push was sent. */
  markPushed(ids: string[]): Promise<void>;
  /** Queues a look at what became of messages Expo took: the first, or a later one for those still without an answer. */
  askReceiptsLater(tickets: readonly string[], look?: number): Promise<void>;
  /** Avatar path → public URL. */
  avatarUrl(path: string): string;
}

export type RowSetJson = Record<string, Record<string, unknown>[]>;

const wireSet = (set: RowSetJson) => Object.fromEntries(Object.entries(set).map(([t, rows]) => [t, rows.map((r) => toWire(t as RowTable, r) as Record<string, unknown>)]));

/** A workout from the rows a social function returned. */
export const workoutOf = (set: RowSetJson): Workout | null => (set.workouts?.length ? (AGGREGATES.workout.fromRows(wireSet(set)) as Workout) : null);
/** The set types a workout's owner counts, from the rows it came with (ADR 0068). */
export const countedOf = (set: RowSetJson): CountedSets => countedSetTypes(setCountsOf(set.set_type_counts ?? []));
/** A share from its row. */
export const shareOf = (row: Record<string, unknown>): Share => AGGREGATES.share.fromRows({ shares: [toWire('shares', row) as Record<string, unknown>] }) as Share;
/** An exercise from its rows. */
export const exerciseOf = (set: RowSetJson): Exercise => AGGREGATES.exercise.fromRows(wireSet(set)) as Exercise;

/** A friend's lifestyle rows (app.social_lifestyle_rows) as domain objects, for the summaries in social-lifestyle.ts. */
export interface LifestyleRows {
  diet: { entries: RowSetJson[]; revisions: Record<string, unknown>[] };
  sleep: { sessions: RowSetJson[]; manualSources: string[] };
  body: { weighIns: Record<string, unknown>[]; sources: { id: string; kind: string }[]; preferences: { dataKind: string; sourceId: string }[]; rateWindowDays: number; hideNumbers: boolean };
}
export const foodEntriesOf = (sets: readonly RowSetJson[]): FoodEntry[] => sets.map((set) => AGGREGATES.food_entry.fromRows(wireSet(set)) as FoodEntry);
export const revisionsOf = (rows: readonly Record<string, unknown>[]): Map<string, FoodRevision> =>
  new Map(rows.map((r) => {
    const rev = revisionOf(toWire('food_revisions', r) as Record<string, unknown>, []);
    return [`${String(r.food_id)}#${rev.revision}`, rev];
  }));
export const sleepSessionsOf = (sets: readonly RowSetJson[]): SleepSession[] => sets.map((set) => AGGREGATES.sleep_session.fromRows(wireSet(set)) as SleepSession);
export const weighInsOf = (rows: readonly Record<string, unknown>[]): WeighIn[] => rows.map((r) => weighInOf(AGGREGATES.body_measurement.fromRows({ body_measurements: [toWire('body_measurements', r) as Record<string, unknown>] }) as BodyMeasurement));

export const pgSocialStore = (db: () => Db, avatarUrl: (path: string) => string): SocialStore => ({
  async call<T>(fn: SocialFn, args: Record<string, unknown>) {
    const all = WITH_LIMITS.has(fn) ? { ...args, lim: SOCIAL_LIMITS } : args;
    const params: unknown[] = [];
    const named = Object.entries(all).map(([k, v]) => {
      if (k === 'lim') {
        params.push(v);
        return `lim => $${params.length}::jsonb`;
      }
      const type = ARG_TYPES[k];
      if (!type) throw new Error(`${fn}: unknown argument ${k}`);
      if (type.endsWith('[]')) {
        params.push(v ?? null);
        const n = `$${params.length}::jsonb`;
        return `${k === 'exercise_ids' ? 'ids' : k} => case when ${n} is null then null else array(select jsonb_array_elements_text(${n}))::${type} end`;
      }
      params.push(v ?? null);
      return `${k} => $${params.length}::${type}`;
    });
    const [r] = await db().unsafe<{ r: T | null }[]>(`select app.${fn}(${named.join(', ')}) as r`, params as never[]);
    return (r?.r ?? null) as T | null;
  },
  async mine(userId) {
    return readUnit(db(), appActor(userId), async (sql) => {
      const tx = new PgTx(sql, userId, new Date().toISOString(), randomUUID(), { kind: 'app', id: userId, name: 'app', scopes: [] });
      const privacy = await tx.aggregate('privacy', {});
      if (!privacy) throw new Error('no privacy settings');
      const { bio, ...settings } = privacy;
      // Who counts as a minor is the database's one rule (app.is_minor_on, spec §9.3).
      const [{ minor }] = await sql<[{ minor: boolean }]>`select app.caller_is_minor() as minor`;
      return { settings, bio, minor };
    });
  },
  async counted(userId) {
    return readUnit(db(), appActor(userId), async (sql) => {
      const tx = new PgTx(sql, userId, new Date().toISOString(), randomUUID(), { kind: 'app', id: userId, name: 'app', scopes: [] });
      return countedFor(tx);
    });
  },
  async duePushes(ids) {
    const sql = db();
    const [r] = await sql<{ r: PushClaim[] }[]>`select app.social_due_pushes(${ids}::uuid[], ${sql.json(SOCIAL_LIMITS as never)}) as r`;
    return r!.r;
  },
  async markPushed(ids) {
    if (ids.length) await db()`select app.social_mark_pushed(${ids}::uuid[])`;
  },
  async askReceiptsLater(tickets, look = 0) {
    if (tickets.length) await db()`insert into private.jobs (kind, payload, run_after) values ('push', ${db().json({ tickets, look } as never)}, now() + make_interval(secs => ${RECEIPTS_AFTER_S[look]!}))`;
  },
  async dropPushTokens(tokens) {
    if (tokens.length) await db()`select app.drop_push_tokens(${tokens}::text[])`;
  },
  avatarUrl,
});
