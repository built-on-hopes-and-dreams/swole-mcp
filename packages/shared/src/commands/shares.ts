/**
 * Shares: your posts of a workout, an exercise or a set (ADR 0029). They speak for you to other
 * people, so only the app writes them (agents never do: `shares` has no agent write scope). A share
 * follows its workout: an edit shows as "edited" (its content key), and a deleted workout takes it down.
 */
import { z } from 'zod';
import type { BaseTx } from '../db/tx.ts';
import { SHARE_KINDS, SOCIAL_LIMITS, shareContentKey, type Share } from '../social.ts';
import { workoutById } from './data.ts';
import { CommandError, defineCommand, noticeSchema } from './define.ts';

const appOnly = { actors: ['app'] as const, runsOn: 'both' as const, scopes: [] as const };
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };
const doneOut = z.object({ notices: z.array(noticeSchema) });

async function liveShare(tx: BaseTx, id: string) {
  const e = await tx.aggregateEntry('share', { id });
  if (!e || e.root.archived_at != null) throw new CommandError('not_found', `No share with id ${id}`, { path: ['shareId'], entity: 'share', id });
  return e.value;
}

async function contentKey(tx: BaseTx, s: Pick<Share, 'workoutId' | 'kind' | 'exerciseInstanceId' | 'setId' | 'includeNote' | 'hideWeights'>) {
  const w = await workoutById(tx, s.workoutId);
  if (!w) throw new CommandError('not_found', `No workout with id ${s.workoutId}`, { path: ['workoutId'], entity: 'workout', id: s.workoutId });
  if (w.value.endedAt == null) throw new CommandError('in_progress', 'Finish the workout before sharing it.', { entity: 'workout', id: s.workoutId });
  return shareContentKey(w.value, s);
}

const shareFields = {
  caption: z.string().trim().max(SOCIAL_LIMITS.captionMax),
  audience: z.enum(['friends', 'everyone']),
  includeNote: z.boolean(),
  hideWeights: z.boolean(),
};

export const createShare = defineCommand({
  name: 'create_share',
  title: 'Share a workout, an exercise or a set',
  description: 'Posts a finished workout, one exercise of it or one set to your friends or everyone.',
  ...appOnly,
  input: z
    .strictObject({
      kind: z.enum(SHARE_KINDS),
      workoutId: z.uuid(),
      exerciseInstanceId: z.uuid().nullable().default(null),
      setId: z.uuid().nullable().default(null),
      caption: shareFields.caption.default(''),
      audience: shareFields.audience,
      includeNote: shareFields.includeNote.default(false),
      hideWeights: shareFields.hideWeights.default(false),
    })
    .refine((s) => (s.kind === 'workout') === (s.exerciseInstanceId == null), { message: 'Only a set or an exercise share names an exercise', path: ['exerciseInstanceId'] })
    .refine((s) => (s.kind === 'set') === (s.setId != null), { message: 'Only a set share names a set', path: ['setId'] }),
  output: z.object({ shareId: z.string(), notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    const id = tx.uuid();
    const s: Share = { id, ...input, contentKey: '', createdAt: tx.now, updatedAt: tx.now };
    await tx.put('share', null, { ...s, contentKey: await contentKey(tx, s) });
    return { shareId: id, notices: [] };
  },
});

export const updateShare = defineCommand({
  name: 'update_share',
  title: 'Change a share',
  description: 'Changes a share’s caption, audience, note or hidden weights. Only what is sent changes.',
  ...appOnly,
  input: z.strictObject({
    shareId: z.uuid(),
    caption: shareFields.caption.optional(),
    audience: shareFields.audience.optional(),
    includeNote: shareFields.includeNote.optional(),
    hideWeights: shareFields.hideWeights.optional(),
  }),
  output: doneOut,
  annotations: write,
  coalesceKey: (i) => `share:${i.shareId}:${Object.keys(i).sort().join(',')}`,
  async run(input, tx) {
    const cur = await liveShare(tx, input.shareId);
    const next: Share = {
      ...cur,
      caption: input.caption ?? cur.caption,
      audience: input.audience ?? cur.audience,
      includeNote: input.includeNote ?? cur.includeNote,
      hideWeights: input.hideWeights ?? cur.hideWeights,
      updatedAt: tx.now,
    };
    // A change of what it shows is the user's own edit, not "edited since shared".
    if (next.includeNote !== cur.includeNote || next.hideWeights !== cur.hideWeights) next.contentKey = await contentKey(tx, next);
    await tx.put('share', cur, next);
    return { notices: [] };
  },
});

export const deleteShare = defineCommand({
  name: 'delete_share',
  title: 'Take a share down',
  description: 'Takes a share down. Cheers and comments on it are kept with it, and undo_change puts it back.',
  ...appOnly,
  input: z.strictObject({ shareId: z.uuid() }),
  output: doneOut,
  annotations: { ...write, destructiveHint: true },
  async run(input, tx) {
    const cur = await liveShare(tx, input.shareId);
    tx.update('shares', { id: cur.id }, { archived_at: tx.now, updated_at: tx.now });
    return { notices: [] };
  },
});

export const SHARE_COMMANDS = [createShare, updateShare, deleteShare];
