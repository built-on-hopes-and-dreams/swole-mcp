/**
 * Deleting a progress photo with Undo (lifestyle principle 10, 2.10: every destructive action shows
 * Undo). The photo is hidden at once and its delete is held for the snackbar's time: Undo shows it
 * again; once the time has passed it is deleted (a recorded photo by `delete_body_photo`, whose job
 * removes the object from the bucket; one still on the upload queue leaves it with whatever reached
 * the bucket). Which of the two is decided when the delete runs, not when it was asked for, so an
 * upload that finished in between is deleted as a row and no row is left pointing at nothing. Held
 * deletes live in a phone-only draft, so one held when the app closed runs at the next start. RN-free.
 */
import type { PhotoFiles, PhotoQueue } from './queue';

/** The held deletes: one phone-only draft (engine.drafts), kind and id. */
export const HELD_DRAFT = { kind: 'photo-delete', id: 'held' } as const;

export interface HeldDelete {
  photoId: string;
  /** When Undo is no longer offered and the delete runs. */
  until: string;
}

/** The ids of the photos whose delete is held now (hidden, not uploaded, not exported). */
export const heldPhotoIds = (drafts: { get<T>(kind: string, id: string): T | null }): string[] => (drafts.get<HeldDelete[]>(HELD_DRAFT.kind, HELD_DRAFT.id) ?? []).map((h) => h.photoId);

export interface DeleteDeps {
  drafts: { get<T>(kind: string, id: string): T | null; put(kind: string, id: string, value: unknown): void };
  now: () => Date;
  queue: Pick<PhotoQueue, 'pending' | 'cancel'>;
  files: Pick<PhotoFiles, 'remove'>;
  /** Whether the photo's row is there now (its upload was recorded). */
  recorded: (photoId: string) => boolean;
  deleteRow: (photoId: string) => Promise<unknown>;
}

export interface PhotoDeletes {
  held(): HeldDelete[];
  /** Hides the photo; its delete runs at the first settle `ms` from now or later. */
  hold(photoId: string, ms: number): void;
  /** Shows the photo again. False when its delete already ran. */
  undo(photoId: string): boolean;
  /** Runs every held delete whose time has passed. Resolves how many ran. */
  settle(): Promise<number>;
}

export function createPhotoDeletes(d: DeleteDeps): PhotoDeletes {
  const list = () => d.drafts.get<HeldDelete[]>(HELD_DRAFT.kind, HELD_DRAFT.id) ?? [];
  const save = (xs: HeldDelete[]) => d.drafts.put(HELD_DRAFT.kind, HELD_DRAFT.id, xs);
  let settling: Promise<number> | null = null;

  async function remove(photoId: string) {
    // Off the queue first: cancel waits for an upload in flight, so a row it recorded is there to see.
    if (d.queue.pending().some((i) => i.photoId === photoId)) await d.queue.cancel(photoId);
    if (d.recorded(photoId)) await d.deleteRow(photoId);
    await d.files.remove(photoId);
  }

  async function settleNow(): Promise<number> {
    let ran = 0;
    for (const h of list()) {
      if (Date.parse(h.until) > d.now().getTime()) continue;
      // Off the list before it runs, so an Undo pressed now finds it gone; back on if it fails (the next settle tries again).
      save(list().filter((x) => x.photoId !== h.photoId));
      try {
        await remove(h.photoId);
      } catch (e) {
        save([...list(), h]);
        throw e;
      }
      ran++;
    }
    return ran;
  }

  return {
    held: list,
    hold(photoId, ms) {
      save([...list().filter((x) => x.photoId !== photoId), { photoId, until: new Date(d.now().getTime() + ms).toISOString() }]);
    },
    undo(photoId) {
      const was = list();
      if (!was.some((x) => x.photoId === photoId)) return false;
      save(was.filter((x) => x.photoId !== photoId));
      return true;
    },
    settle() {
      settling ??= settleNow().finally(() => {
        settling = null;
      });
      return settling;
    },
  };
}
