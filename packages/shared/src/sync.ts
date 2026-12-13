/**
 * Sync contract (ADR 0008). The device pushes its outbox; the server upserts by client id with
 * last-write-wins on `updatedAt` and acks each change. Pushing the same change twice is harmless.
 */
import { z } from 'zod';
import { workoutSchema } from './workout.ts';

/** Every syncable entity: its name on the wire and the schema of its document. */
export const SYNC_ENTITIES = {
  workout: workoutSchema,
} as const;
export type SyncEntity = keyof typeof SYNC_ENTITIES;
export const syncEntitySchema = z.enum(Object.keys(SYNC_ENTITIES) as [SyncEntity, ...SyncEntity[]]);

export const syncChangeSchema = z.object({
  /** Outbox sequence number on the device; echoed back in the ack. */
  seq: z.number().int(),
  entity: syncEntitySchema,
  id: z.string(),
  op: z.enum(['upsert', 'delete']),
  /** Full document for upsert (validated per entity on the server), null for delete. */
  doc: z.unknown().nullable(),
  updatedAt: z.iso.datetime({ offset: true }),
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
