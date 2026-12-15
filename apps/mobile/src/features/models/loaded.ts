import { useEffect, useSyncExternalStore } from 'react';
import { keepLoaded, type LoadedModel } from './keepLoaded';
import { modelFiles, reportLoadFailure, setLoadRetry, type ModelKind } from './registry';
import { clearTimings, recordLoad, timed } from './timing';

/**
 * A model loaded into memory once its files are on the phone, shared by every screen
 * (`keepLoaded`): loaded when a screen first wants it, freed when its files are removed. Loading
 * takes a while (seconds for the assistant), so screens get null until it is done. A failed load
 * shows on the settings line: Try again loads the same files again, and after a second failure
 * downloads them anew.
 */
const models = new Map<ModelKind, LoadedModel<unknown>>();
function modelOf<T extends { dispose: () => void }>(kind: ModelKind, load: () => Promise<T>): LoadedModel<T> | null {
  const existing = models.get(kind);
  if (existing) return existing as LoadedModel<T>;
  const files = modelFiles(kind);
  if (!files) return null;
  const made = keepLoaded(
    {
      isReady: files.isReady,
      subscribe: (fn) =>
        files.subscribe(() => {
          // New or removed files: an earlier failure no longer applies.
          if (!files.isReady()) {
            reportLoadFailure(kind, null);
            clearTimings(kind);
          }
          fn();
        }),
    },
    // Timed for the settings line (timing.ts).
    () => timed(load, (ms) => recordLoad(kind, ms)),
    (e) => {
      console.warn(`[models] loading the ${kind} model failed:`, e);
      reportLoadFailure(kind, e instanceof Error ? e.message : String(e));
    },
  );
  setLoadRetry(kind, made.retry);
  // Loaded (after a Try again): the earlier failure no longer applies.
  made.subscribe(() => {
    if (made.get()) reportLoadFailure(kind, null);
  });
  models.set(kind, made);
  return made;
}

const NOTHING = () => () => {};

export function useLoadedModel<T extends { dispose: () => void }>(kind: ModelKind, load: () => Promise<T>): T | null {
  const model = modelOf(kind, load);
  useEffect(() => model?.want(), [model]);
  return useSyncExternalStore(model?.subscribe ?? NOTHING, () => model?.get() ?? null);
}
