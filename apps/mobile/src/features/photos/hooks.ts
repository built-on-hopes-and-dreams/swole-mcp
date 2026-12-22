/**
 * The photo screens' reads: the user's progress photos (rows, which exist once a photo's upload
 * succeeded, plus the ones still on this phone's upload queue, less any whose delete is held for
 * Undo), this phone's photo key, and one
 * photo opened for drawing. Photos are the app's own: no agent reads or writes them (O-5).
 */
import { useEffect, useState } from 'react';
import { draftsTable } from '../../data/engine';
import { useLocal } from '../../data/hooks';
import { useUserScope } from '../../user/UserScope';
import { dayOfAt } from '../body/hooks';
import { HELD_DRAFT, type HeldDelete } from './deletes';
import { QUEUE_DRAFT, type UploadItem } from './queue';
import { onPhotoKey, openPhotoUri, photoKey } from './service';
import type { PhotoKey } from './store';

export interface Photo {
  id: string;
  at: string;
  day: string;
  pose: string;
  width: number;
  height: number;
  keyId: string;
  /** Still on this phone's upload queue. */
  uploading: boolean;
}

/** Every photo, newest first (one pose or all). */
export function usePhotos(pose: string | null = null): Photo[] {
  const { engine } = useUserScope();
  return useLocal(
    engine,
    ['body_photos', draftsTable(QUEUE_DRAFT.kind), draftsTable(HELD_DRAFT.kind)],
    () => {
      // A photo deleted with Undo still pending is hidden.
      const held = new Set((engine.drafts.get<HeldDelete[]>(HELD_DRAFT.kind, HELD_DRAFT.id) ?? []).map((h) => h.photoId));
      const saved = engine.aggregates('body_photo', {}, [['at', 'desc']]).map(({ value: p }) => ({ id: p.id, at: p.at, day: dayOfAt(p.at), pose: p.poseId, width: p.width, height: p.height, keyId: p.keyId, uploading: false }));
      const queued = (engine.drafts.get<UploadItem[]>(QUEUE_DRAFT.kind, QUEUE_DRAFT.id) ?? [])
        .filter((q) => !saved.some((s) => s.id === q.photoId))
        .map((q) => ({ id: q.photoId, at: q.at, day: dayOfAt(q.at), pose: q.pose, width: q.width, height: q.height, keyId: q.keyId, uploading: true }));
      return [...queued, ...saved].filter((p) => !held.has(p.id) && (!pose || p.pose === pose)).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    },
    [pose],
  );
}

/** This phone's photo key: undefined while it is read, null when the phone has none. */
export function usePhotoKey(): PhotoKey | null | undefined {
  const { engine } = useUserScope();
  const [key, setKey] = useState<PhotoKey | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const read = () => void photoKey(engine.owner).then((k) => live && setKey(k));
    read();
    const stop = onPhotoKey(read);
    return () => {
      live = false;
      stop();
    };
  }, [engine]);
  return key;
}

export type Opened = { kind: 'loading' } | { kind: 'ok'; uri: string } | { kind: 'locked' } | { kind: 'missing' };

/** One photo opened for drawing (in memory only). */
export function useOpenedPhoto(photo: { id: string; keyId: string } | null): Opened {
  const { engine } = useUserScope();
  const [state, setState] = useState<Opened>({ kind: 'loading' });
  useEffect(() => {
    if (!photo) return;
    let live = true;
    setState({ kind: 'loading' });
    openPhotoUri(engine.owner, photo).then(
      (r) => live && setState(r),
      () => live && setState({ kind: 'missing' }),
    );
    return () => {
      live = false;
    };
  }, [engine, photo?.id, photo?.keyId]); // eslint-disable-line react-hooks/exhaustive-deps
  return photo ? state : { kind: 'missing' };
}
