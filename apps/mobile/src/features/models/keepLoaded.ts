/**
 * Keeps one on-device model loaded in memory while its files are on the phone (ADR 0027). Plain
 * code so every path is tested without the native library:
 * - loads once something wants it and the files are ready; stays loaded after screens close, so
 *   coming back is instant;
 * - frees it as soon as the files go (Remove), whether or not a screen is open;
 * - a load that finishes after its files went is freed at once, and a new load waits for an older
 *   one to finish, so two copies are never in memory together;
 * - a failed load is reported and not retried by itself until the files change (downloaded
 *   again); `retry` tries the same files once more (the settings line's Try again).
 */
export interface LoadSource {
  isReady: () => boolean;
  subscribe: (fn: () => void) => () => void;
}

export interface LoadedModel<T> {
  get: () => T | null;
  subscribe: (fn: () => void) => () => void;
  /** Marks that a screen wants the model; returns the release. */
  want: () => () => void;
  /** After a failed load, loads the same files again (if something wants the model). */
  retry: () => void;
}

export function keepLoaded<T extends { dispose: () => void }>(
  source: LoadSource,
  load: () => Promise<T>,
  onError: (e: unknown) => void,
): LoadedModel<T> {
  let value: T | null = null;
  /** Bumped whenever the files stop being ready: a load from an older generation is stale. */
  let generation = 0;
  let loadingGeneration = -1;
  let failedGeneration = -1;
  let wanted = 0;
  /** The latest load, finished or not: the next one starts after it. */
  let last: Promise<void> = Promise.resolve();
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((f) => f());

  const sync = () => {
    if (!source.isReady()) {
      if (value === null && loadingGeneration !== generation && failedGeneration !== generation) return;
      generation += 1;
      const old = value;
      value = null;
      old?.dispose();
      notify();
      return;
    }
    if (value || wanted === 0 || loadingGeneration === generation || failedGeneration === generation) return;
    const mine = generation;
    loadingGeneration = mine;
    last = last.then(async () => {
      try {
        if (mine !== generation) return;
        const v = await load();
        if (mine !== generation) return v.dispose();
        value = v;
      } catch (e) {
        if (mine === generation) {
          failedGeneration = mine;
          onError(e);
        }
      } finally {
        if (loadingGeneration === mine) loadingGeneration = -1;
        notify();
      }
    });
  };

  source.subscribe(sync);
  return {
    get: () => value,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    retry: () => {
      if (failedGeneration !== generation) return;
      failedGeneration = -1;
      sync();
    },
    want: () => {
      wanted += 1;
      sync();
      let released = false;
      return () => {
        if (released) return;
        released = true;
        wanted -= 1;
      };
    },
  };
}
