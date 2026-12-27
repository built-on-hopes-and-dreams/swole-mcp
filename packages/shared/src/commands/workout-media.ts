/**
 * Photos and videos of a workout (ADR 0088). The row is written the moment one is added, so it shows at
 * once, offline too; its file follows, and `finish_workout_media_upload` says it arrived. Only the app
 * writes them, and no agent opens a file. A set or exercise that is removed leaves its photos with the
 * exercise or the workout (the table's own keys do that, for every command that removes one).
 */
import { z } from 'zod';
import { WORKOUT_MEDIA, WORKOUT_MEDIA_AUDIENCES, WORKOUT_MEDIA_BUCKET, WORKOUT_MEDIA_KINDS, workoutMediaPath } from '../workout-media.ts';
import type { BaseTx } from '../db/tx.ts';
import { workoutById } from './data.ts';
import { CommandError, defineCommand, noticeSchema } from './define.ts';

const appOnly = { actors: ['app'] as const, runsOn: 'both' as const, scopes: [] as const };
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: true };
const doneOut = z.object({ notices: z.array(noticeSchema) });
const px = z.number().int().min(1).max(20000);

async function mediaById(tx: BaseTx, id: string) {
  const m = await tx.aggregate('workout_media', { id });
  if (!m) throw new CommandError('not_found', `No photo or video with id ${id}`, { path: ['mediaId'], entity: 'workout_media', id });
  return m;
}

export const addWorkoutMedia = defineCommand({
  name: 'add_workout_media',
  title: 'Add a photo or video to a workout',
  description: 'Adds a photo or video to a workout, one of its exercises or one of its sets. Its file is uploaded apart.',
  ...appOnly,
  input: z
    .strictObject({
      mediaId: z.uuid(),
      workoutId: z.uuid(),
      exerciseInstanceId: z.uuid().nullable().default(null),
      setId: z.uuid().nullable().default(null),
      kind: z.enum(WORKOUT_MEDIA_KINDS),
      width: px,
      height: px,
      durationMs: z
        .number()
        .int()
        .min(1)
        // An encoder ends on a whole frame, a little past the cut.
        .max(WORKOUT_MEDIA.videoSec * 1000 + 1000)
        .nullable()
        .default(null),
    })
    .refine((m) => (m.kind === 'video') === (m.durationMs != null), { message: 'Only a video has a length', path: ['durationMs'] })
    .refine((m) => m.setId == null || m.exerciseInstanceId != null, { message: 'A set’s photo names its exercise too', path: ['exerciseInstanceId'] }),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    const w = await workoutById(tx, input.workoutId);
    if (!w) throw new CommandError('not_found', `No workout with id ${input.workoutId}`, { path: ['workoutId'], entity: 'workout', id: input.workoutId });
    const exercise = w.value.exercises.find((e) => e.id === input.exerciseInstanceId);
    if (input.exerciseInstanceId && !exercise) throw new CommandError('not_found', 'That exercise is not in the workout any more.', { path: ['exerciseInstanceId'] });
    if (input.setId && !exercise!.sets.some((s) => s.id === input.setId)) throw new CommandError('not_found', 'That set is not in the workout any more.', { path: ['setId'] });
    const has = await tx.select('workout_media', { workout_id: input.workoutId });
    if (has.length >= WORKOUT_MEDIA.perWorkout) throw new CommandError('invalid', `A workout holds up to ${WORKOUT_MEDIA.perWorkout} photos and videos.`, { path: ['workoutId'] });
    const { mediaId, ...rest } = input;
    await tx.put('workout_media', null, { id: mediaId, ...rest, audience: 'workout', createdAt: tx.now, uploadedAt: null });
    return { notices: [] };
  },
});

export const finishWorkoutMediaUpload = defineCommand({
  name: 'finish_workout_media_upload',
  title: 'A photo or video is uploaded',
  description: 'Says that the file of a photo or video is in the bucket, so others who may see it can.',
  ...appOnly,
  input: z.strictObject({ mediaId: z.uuid() }),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    const m = await mediaById(tx, input.mediaId);
    if (!m.uploadedAt) await tx.put('workout_media', m, { ...m, uploadedAt: tx.now });
    return { notices: [] };
  },
});

export const setWorkoutMediaAudience = defineCommand({
  name: 'set_workout_media_audience',
  title: 'Who sees a photo or video',
  description: 'workout: whoever the workout is shared with. only_me: nobody else, also in a shared workout.',
  ...appOnly,
  input: z.strictObject({ mediaId: z.uuid(), audience: z.enum(WORKOUT_MEDIA_AUDIENCES) }),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    const m = await mediaById(tx, input.mediaId);
    await tx.put('workout_media', m, { ...m, audience: input.audience });
    return { notices: [] };
  },
});

export const deleteWorkoutMedia = defineCommand({
  name: 'delete_workout_media',
  title: 'Delete a photo or video',
  description: 'Deletes a photo or video of a workout, and its files.',
  ...appOnly,
  input: z.strictObject({ mediaId: z.uuid() }),
  output: doneOut,
  annotations: { ...write, destructiveHint: true },
  async run(input, tx) {
    const m = await mediaById(tx, input.mediaId);
    tx.delete('workout_media', { id: m.id });
    for (const file of [m.kind, 'thumb'] as const) tx.effect({ kind: 'delete_storage', payload: { bucket: WORKOUT_MEDIA_BUCKET, path: workoutMediaPath(tx.owner, m.id, file) } });
    return { notices: [] };
  },
});

export const WORKOUT_MEDIA_COMMANDS = [addWorkoutMedia, finishWorkoutMediaUpload, setWorkoutMediaAudience, deleteWorkoutMedia];
