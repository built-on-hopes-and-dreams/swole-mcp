/**
 * The sync protocol (ADR 0049, build spec §5): the phone pushes the commands it ran optimistically,
 * in order, and pulls the change log as row images. One protocol, one write path: every change is a
 * command (commands/), every row a typed row (db/rows.gen.ts).
 */
import { z } from 'zod';
import { commandErrorSchema, noticeSchema } from './commands/define.ts';

/**
 * The protocol this build speaks, and the one number that says whether an app and a server can work together (ADR 0085).
 * An app on a lower one gets 426, keeps its queue, and is held at an update screen once there is an update to get.
 * It goes up whenever an app from before can't work with this server: a synced table added or replaced (such an app can't
 * store its rows; sync-protocol.test.ts asks), or any other call it makes that would now fail. Nothing else raises it. History:
 * 1 the relational tables (ADR 0049) · 2 progression rules, counted sets and timers (ADRs 0068, 0069, 0071) · 3 one table of body measurements (ADR 0073) · 4 photos and videos of a workout (ADR 0088) · 5 hip flexors and neck, muscles an app from before can't draw or name (ADR 0120)
 */
export const SYNC_PROTOCOL = 5;
/** Mutations in one push. */
export const SYNC_PUSH_MAX = 100;
/** Rows in one pull page (a page never splits one change, so a single big change may exceed it). */
export const SYNC_PULL_LIMIT = 500;
/** Rows in one snapshot page. */
export const SYNC_SNAPSHOT_LIMIT = 1000;
/** The name the change log gives the app's own change sets (the server's runner and the phone's log write it). */
export const APP_ACTOR_NAME = 'Swole app';
/** How far ahead of the server's clock a phone's issuedAt may be. */
export const ISSUED_AT_SKEW_MS = 5 * 60_000;

/** POST /v1/sync/register: one local database, before its first push. */
export const syncRegisterSchema = z.strictObject({
  clientId: z.uuid(),
  deviceId: z.uuid(),
  platform: z.enum(['android', 'ios', 'web', 'watch']),
  name: z.string().max(80).default(''),
  appVersion: z.string().min(1).max(40),
  protocol: z.int(),
});
export type SyncRegister = z.input<typeof syncRegisterSchema>;

export const syncMutationSchema = z.strictObject({
  /** client_mutation_id: strictly increasing per client. */
  id: z.int().min(1),
  changeId: z.uuid(),
  command: z.string().min(1).max(80),
  input: z.unknown(),
  issuedAt: z.iso.datetime({ offset: true }),
  /** Several commands that are one user action (an editor save): undone together. */
  groupId: z.uuid().optional(),
});
export type SyncMutation = z.infer<typeof syncMutationSchema>;

/** POST /v1/sync/push */
export const syncPushRequestSchema = z.strictObject({
  clientId: z.uuid(),
  protocol: z.int(),
  /** The phone's pull cursor when it made these: conflict notices compare against it. */
  baseSeq: z.int().min(0),
  mutations: z.array(syncMutationSchema).min(1).max(SYNC_PUSH_MAX),
});
export type SyncPushRequest = z.infer<typeof syncPushRequestSchema>;

export const syncPushResultSchema = z.object({
  id: z.int(),
  status: z.enum(['committed', 'rejected', 'duplicate']),
  seq: z.int().nullable().optional(),
  notices: z.array(noticeSchema),
  error: commandErrorSchema.optional(),
});
export const syncPushResponseSchema = z.object({ results: z.array(syncPushResultSchema), lastMutationId: z.int() });
export type SyncPushResponse = z.infer<typeof syncPushResponseSchema>;
/** 409 on a gap: resend from this id. */
export const syncPushGapSchema = z.object({ error: z.literal('gap'), expected: z.int() });

/** Who wrote a row: shown as "Claude edited" (LiveRow, LiveMark). */
export const syncAuthorSchema = z.object({ kind: z.enum(['app', 'agent', 'system']), name: z.string(), clientId: z.uuid().nullable().optional() });

export const syncPullRowSchema = z.object({
  tbl: z.string(),
  key: z.record(z.string(), z.unknown()),
  op: z.enum(['upsert', 'delete']),
  row: z.record(z.string(), z.unknown()).optional(),
  seq: z.int(),
  by: syncAuthorSchema,
  /** Changed columns of an update. */
  cols: z.array(z.string()).optional(),
});
export type SyncPullRow = z.infer<typeof syncPullRowSchema>;

/** GET /v1/sync/pull?clientId=&cursor=&limit= */
export const syncPullResponseSchema = z.union([
  z.object({ reset: z.literal(true) }),
  z.object({
    rows: z.array(syncPullRowSchema),
    cursor: z.int(),
    more: z.boolean(),
    /** Only on the last page: every mutation up to it is in these rows or earlier. */
    lastMutationId: z.int().optional(),
    /** The newest catalogue releases the rows may reference: fetch them first. */
    catalog: z.object({ exercises: z.int(), foods: z.int() }),
  }),
]);
export type SyncPullResponse = z.infer<typeof syncPullResponseSchema>;

/** Where a snapshot goes on: a table, after the row of that key (null: from its start). */
export const syncSnapshotPlaceSchema = z.object({ table: z.string(), after: z.record(z.string(), z.unknown()).nullable() });
export type SyncSnapshotPlace = z.infer<typeof syncSnapshotPlaceSchema>;

/**
 * GET /v1/sync/snapshot?from=&s= : up to SYNC_SNAPSHOT_LIMIT rows across as many tables as they fill, in
 * rank order (parents first), so a phone's first load is one request, not one a table. Tables with no
 * rows are left out.
 */
export const syncSnapshotResponseSchema = z.object({
  /** The change number the snapshot is taken at: pull from it afterwards. */
  s: z.int(),
  tables: z.array(z.object({ table: z.string(), rows: z.array(z.record(z.string(), z.unknown())) })),
  /** What to pass as `from` for the next page; null when this was the last. */
  next: syncSnapshotPlaceSchema.nullable(),
});
export type SyncSnapshotResponse = z.infer<typeof syncSnapshotResponseSchema>;

/** GET /v1/sync/snapshot?table=&after=&s= : one table a request, as app build 9 (Dec 23) asks until its update reaches it. */
export interface SyncSnapshotTableResponse {
  table: string;
  s: number;
  rows: Record<string, unknown>[];
  after: Record<string, unknown> | null;
  next: string | null;
}

/** POST: this phone's Expo push token, null to forget it. 404 until the device is registered (/v1/sync/register). Both sides take the address from here. */
export const PUSH_TOKEN_PATH = '/v1/devices/push-token';
export const pushTokenSchema = z.strictObject({ deviceId: z.uuid(), token: z.string().min(10).max(200).nullable() });

/** The live signal's payload on `user:<id>`, event `sync`: pull when `seq` is past your cursor, unless it was your own push. */
export const syncSignalSchema = z.object({ seq: z.int(), clientId: z.uuid().nullable() });
