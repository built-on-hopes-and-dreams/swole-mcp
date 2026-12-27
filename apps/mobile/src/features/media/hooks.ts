/** What the screens read of a workout's photos and videos: the rows (there the moment one is added), and what the phone still has to do for each. */
import { createElement, useCallback, useMemo } from 'react';
import { useStore } from 'zustand';
import type { SharedMedia, WorkoutMedia } from '@swole/shared';
import { draftsTable, type Engine } from '../../data/engine';
import { useLocal } from '../../data/hooks';
import { useDialog } from '../../ui/dialog/DialogHost';
import { MEDIA_JOBS, type MediaJobs } from './queue';
import { TrimSheet } from './TrimSheet';
import { addMedia, adding, mediaOf, type MediaSource, type MediaTarget, type Trim } from './service';

/** One to draw: whose it is, and for the user's own what the phone still has to do. */
export interface MediaItem extends SharedMedia {
  owner: string;
  own: { audience: WorkoutMedia['audience']; state: 'uploaded' | 'waiting' | 'failed' } | null;
}

/** One exercise with its sets, one set, or what is of the whole workout. */
export type MediaPart = { exercise: string } | { set: string } | 'workout';
const isOf = (part: MediaPart | undefined, m: { exerciseInstanceId: string | null; setId: string | null }) =>
  !part || (part === 'workout' ? !m.exerciseInstanceId : 'set' in part ? m.setId === part.set : m.exerciseInstanceId === part.exercise);

/** The user's own of one workout, oldest first. `part` narrows them. */
export function useWorkoutMedia(engine: Engine, workoutId: string, part?: MediaPart): MediaItem[] {
  const key = JSON.stringify(part ?? null);
  return useLocal(
    engine,
    ['workout_media', draftsTable(MEDIA_JOBS.kind)],
    () => {
      const jobs = engine.drafts.get<MediaJobs>(MEDIA_JOBS.kind, MEDIA_JOBS.id) ?? {};
      return mediaOf(engine, workoutId)
        .filter((m) => isOf(part, m))
        .map(({ audience, uploadedAt, ...m }) => ({ ...m, owner: engine.owner, own: { audience, state: uploadedAt ? 'uploaded' : jobs[m.id]?.failed ? 'failed' : 'waiting' } }));
    },
    [workoutId, key],
  );
}

/** What a post carries, for whoever reads it: the user's own say too who sees each. */
export function usePostMedia(engine: Engine, owner: string, media: readonly SharedMedia[]): MediaItem[] {
  const ids = media.map((m) => m.id).join();
  const mine = useLocal(engine, ['workout_media'], () => new Map(owner === engine.owner ? media.map((m) => [m.id, engine.aggregates('workout_media', { id: m.id })[0]?.value.audience]) : []), [owner, ids]);
  return useMemo(
    () =>
      owner !== engine.owner
        ? media.map((m) => ({ ...m, owner, own: null }))
        : // One the user has just deleted is gone here before the post is read again.
          media.flatMap((m) => {
            const audience = mine.get(m.id);
            return audience ? { ...m, owner, own: { audience, state: 'uploaded' as const } } : [];
          }),
    [engine, media, owner, mine],
  );
}

/** What a post of a part of the user's workout would show of them. */
export const sharedMediaOf = (engine: Engine, workoutId: string, part: { kind: 'set' | 'exercise' | 'workout'; exerciseInstanceId: string | null; setId: string | null }): MediaItem[] =>
  mediaOf(engine, workoutId)
    .filter((m) => m.audience === 'workout' && isOf(part.kind === 'set' ? { set: part.setId! } : part.kind === 'exercise' ? { exercise: part.exerciseInstanceId! } : undefined, m))
    .map((m) => ({ ...m, owner: engine.owner, own: null }));

/** How many are on their way in. */
export const useAdding = (workoutId: string, part?: MediaPart) => useStore(adding, (s) => s.to.filter((m) => m.workoutId === workoutId && isOf(part, m)).length);

/** Asks which minute of a long video to keep. */
export function useTrim(): Trim {
  const dialog = useDialog();
  return useCallback(
    (video) =>
      new Promise((resolve) =>
        dialog.sheet((close) => createElement(TrimSheet, { ...video, onDone: (startMs: number | null) => close(() => resolve(startMs)) }), { dismissable: false }),
      ),
    [dialog],
  );
}

/** Takes or chooses photos and videos for a part of a workout. */
export function useAddMedia(engine: Engine): (target: MediaTarget, source: MediaSource) => void {
  const trim = useTrim();
  return (target, source) => void addMedia(engine, target, source, trim);
}
