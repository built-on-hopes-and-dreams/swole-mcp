/** What the screens read of a workout's photos and videos: the rows (there the moment one is added), and what the phone still has to do for each. */
import { createElement, useEffect, useState } from 'react';
import { useStore } from 'zustand';
import type { SharedMedia, WorkoutMedia } from '@swole/shared';
import { draftsTable, type Engine } from '../../data/engine';
import { useLocal } from '../../data/hooks';
import { storageToken } from '../../lib/storage/phone';
import { useDialog } from '../../ui/dialog/DialogHost';
import { MEDIA_JOBS, type MediaJobs } from './queue';
import { TrimSheet } from './TrimSheet';
import { addMedia, adding, mediaOf, type MediaSource, type MediaTarget } from './service';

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

/** What a post of a part of the user's workout would show of them. */
export const sharedMediaOf = (engine: Engine, workoutId: string, part: { kind: 'set' | 'exercise' | 'workout'; exerciseInstanceId: string | null; setId: string | null }): MediaItem[] =>
  mediaOf(engine, workoutId)
    .filter((m) => m.audience === 'workout' && isOf(part.kind === 'set' ? { set: part.setId! } : part.kind === 'exercise' ? { exercise: part.exerciseInstanceId! } : undefined, m))
    .map((m) => ({ ...m, owner: engine.owner, own: null }));

/** How many are on their way in. */
export const useAdding = (workoutId: string, part?: MediaPart) => useStore(adding, (s) => s.to.filter((m) => m.workoutId === workoutId && isOf(part, m)).length);

/** Takes or chooses photos and videos for a part of a workout, asking which minute of a long video to keep. */
export function useAddMedia(engine: Engine): (target: MediaTarget, source: MediaSource) => void {
  const dialog = useDialog();
  return (target, source) =>
    void addMedia(
      engine,
      target,
      source,
      (video) =>
        new Promise((resolve) =>
          dialog.sheet((close) => createElement(TrimSheet, { ...video, onDone: (startMs: number | null) => close(() => resolve(startMs)) }), { dismissable: false }),
        ),
    );
}

let last: string | null = null;
/** The session files in the private bucket are read with; null until it is known. */
export function useStorageToken(): string | null {
  const [token, setToken] = useState(last);
  useEffect(() => {
    let live = true;
    void storageToken().then((t) => {
      last = t;
      if (live) setToken(t);
    });
    return () => {
      live = false;
    };
  }, []);
  return token;
}
