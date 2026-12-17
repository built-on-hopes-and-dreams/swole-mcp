/**
 * Sync contract (ADR 0008). The device pushes its outbox; the server upserts by client id with
 * last-write-wins on `updatedAt` and acks each change. Pushing the same change twice is harmless.
 * Pull returns the caller's own records changed after a cursor, so a second phone or a reinstall
 * gets everything back. The cursor follows the user's change numbers (ADR 0030), so a change is
 * pullable the moment it commits; a live signal (live.ts) says when to pull.
 */
import { z } from 'zod';
import { customExerciseSchema, exercisePrefSchema } from './exercises.ts';
import { routineSchema } from './routines.ts';
import { templateSchema } from './templates.ts';
import { workoutSchema } from './workout.ts';
import { shareSchema } from './social.ts';

/**
 * Every syncable entity: its name on the wire and the schema of its document. The record id is
 * the document's `id`, except exercise_pref, which is keyed by its `exerciseId`.
 */
export const SYNC_ENTITIES = {
  workout: workoutSchema,
  exercise: customExerciseSchema,
  exercise_pref: exercisePrefSchema,
  template: templateSchema,
  routine: routineSchema,
  share: shareSchema,
} as const;
export type SyncEntity = keyof typeof SYNC_ENTITIES;
export const syncEntitySchema = z.enum(Object.keys(SYNC_ENTITIES) as [SyncEntity, ...SyncEntity[]]);

/** The record id a document is stored under. */
export const syncIdOf = (entity: SyncEntity, doc: { id?: string; exerciseId?: string }): string | undefined =>
  entity === 'exercise_pref' ? doc.exerciseId : doc.id;

const isoTime = z.iso.datetime({ offset: true });

export const syncChangeSchema = z.object({
  /** Outbox sequence number on the device; echoed back in the ack. */
  seq: z.number().int(),
  entity: syncEntitySchema,
  id: z.string().min(1).max(80),
  op: z.enum(['upsert', 'delete']),
  /** Full document (validated per entity on the server). Required for upsert; a delete may send the last one, else null. */
  doc: z.unknown().nullable(),
  updatedAt: isoTime,
});
export type SyncChange = z.infer<typeof syncChangeSchema>;

export const syncPushRequestSchema = z.object({ changes: z.array(syncChangeSchema).min(1).max(100) });
export type SyncPushRequest = z.infer<typeof syncPushRequestSchema>;

export const syncPushResponseSchema = z.object({
  results: z.array(
    z.object({
      seq: z.number().int(),
      /** ok = stored (or a newer version already was). rejected = invalid; the device keeps it and shows it. */
      status: z.enum(['ok', 'rejected']),
      error: z.string().optional(),
    }),
  ),
});
export type SyncPushResponse = z.infer<typeof syncPushResponseSchema>;

/** One record in a pull. `doc` is null for a record deleted on another device. */
export const syncRecordSchema = z.object({
  entity: syncEntitySchema,
  id: z.string(),
  doc: z.unknown().nullable(),
  updatedAt: isoTime,
  deleted: z.boolean(),
  /** The agent that wrote this version, by the name the agent change log shows; null when the user's own app did. */
  by: z.string().nullable(),
});
export type SyncRecord = z.infer<typeof syncRecordSchema>;

export const SYNC_PULL_LIMIT = 200;

export const syncPullResponseSchema = z.object({
  records: z.array(syncRecordSchema),
  /** Pass back as `?cursor=` for the next page or the next pull. Opaque. */
  cursor: z.string().nullable(),
  /** More pages wait now: pull again straight away. */
  more: z.boolean(),
});
export type SyncPullResponse = z.infer<typeof syncPullResponseSchema>;
