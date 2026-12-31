/**
 * Downloads an on-device model's files (ADR 0027): only on Wi-Fi, only while the app is open, and
 * resumable (the downloader keeps a partial file, so a stop loses nothing). Plain code over three
 * small interfaces so every path is tested without the network or the native downloader.
 */
import { failed } from '../../ui/notice/notSaved';

export interface ModelFile {
  url: string;
  /** Rough size in bytes, to weight overall progress across files. */
  bytes: number;
}

export interface Downloader {
  isDownloaded: (url: string) => Promise<boolean>;
  /** Resumes a partial file. Rejects when `signal` aborts. */
  download: (url: string, opts: { onProgress: (fraction: number) => void; signal: AbortSignal }) => Promise<void>;
  /** Deletes the file and any partial file. */
  remove: (url: string) => Promise<void>;
}

/** Whether a download may run now: on Wi-Fi with the app in front. */
export interface DownloadConditions {
  allowed: () => Promise<boolean>;
  /** Calls back whenever Wi-Fi or the app state changes. */
  subscribe: (fn: () => void) => () => void;
}

export type DownloadState =
  | { status: 'absent' }
  | { status: 'waiting'; progress: number }
  | { status: 'downloading'; progress: number }
  | { status: 'ready' }
  | { status: 'failed'; progress: number; error: string };

export interface ModelDownload {
  getState: () => DownloadState;
  subscribe: (fn: (s: DownloadState) => void) => () => void;
  /** Looks at what is on disk: ready, or absent. Call once at start. */
  refresh: () => Promise<void>;
  /** Starts (or resumes) the download; it waits for Wi-Fi and the app in front, and pauses without them. */
  start: () => void;
  /** Stops and deletes the files. */
  remove: () => Promise<void>;
}

export function createModelDownload(files: readonly ModelFile[], downloader: Downloader, conditions: DownloadConditions): ModelDownload {
  const total = files.reduce((s, f) => s + f.bytes, 0) || 1;
  let state: DownloadState = { status: 'absent' };
  const listeners = new Set<(s: DownloadState) => void>();
  const set = (s: DownloadState) => {
    state = s;
    listeners.forEach((f) => f(s));
  };
  const done = new Set<string>();
  const fraction = new Map<string, number>();
  const progress = () => files.reduce((s, f) => s + f.bytes * (done.has(f.url) ? 1 : (fraction.get(f.url) ?? 0)), 0) / total;

  let wanted = false;
  let running: AbortController | null = null;
  /** The file transfer under way, so `remove` deletes only once a stopped transfer has let go of its files. */
  let transfer: Promise<void> | null = null;
  let unsubscribe: (() => void) | null = null;
  // Counts Wi-Fi and app changes, so a run whose check answered for an older moment can tell.
  let changes = 0;

  const stopWatching = () => {
    unsubscribe?.();
    unsubscribe = null;
  };

  const allowedNow = async () => {
    try {
      return await conditions.allowed();
    } catch {
      // Unknown network or app state counts as "not now"; the next change asks again.
      return false;
    }
  };

  const run = async () => {
    if (!wanted || running) return;
    // Claim the run before any await, so two changes at once start one download.
    const ac = new AbortController();
    running = ac;
    const seen = changes;
    const ok = await allowedNow();
    if (!ok || ac.signal.aborted) {
      if (running !== ac) return;
      running = null;
      if (!wanted) return;
      set({ status: 'waiting', progress: progress() });
      // Conditions changed while checking (paused, or Wi-Fi came on): their change was ignored
      // because this run held the claim, so check once more. Only an outside change leads here.
      if (ac.signal.aborted || changes !== seen) void run();
      return;
    }
    set({ status: 'downloading', progress: progress() });
    try {
      for (const f of files) {
        if (done.has(f.url)) continue;
        if (await downloader.isDownloaded(f.url)) {
          done.add(f.url);
          continue;
        }
        const t = downloader.download(f.url, {
          signal: ac.signal,
          onProgress: (p) => {
            fraction.set(f.url, Math.max(0, Math.min(1, p)));
            if (!ac.signal.aborted && running === ac) set({ status: 'downloading', progress: progress() });
          },
        });
        transfer = t;
        try {
          await t;
        } finally {
          if (transfer === t) transfer = null;
        }
        if (ac.signal.aborted) throw new Error('aborted');
        done.add(f.url);
      }
      if (running !== ac) return;
      running = null;
      stopWatching();
      wanted = false;
      set({ status: 'ready' });
    } catch (e) {
      // A newer run or `remove` owns the state now.
      if (running !== ac) return;
      running = null;
      if (ac.signal.aborted) {
        // Paused (Wi-Fi lost or app left). If conditions came back while the abort settled,
        // nobody else will start the run again, so look once more.
        if (wanted) {
          set({ status: 'waiting', progress: progress() });
          void run();
        }
      } else {
        // Stop trying until asked again (the settings line offers a retry).
        wanted = false;
        stopWatching();
        set({ status: 'failed', progress: progress(), error: failed('downloading a model', e) });
      }
    }
  };

  const onChange = () => {
    changes++;
    void allowedNow().then((ok) => {
      if (!ok) running?.abort();
      else void run();
    });
  };

  return {
    getState: () => state,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    refresh: async () => {
      const present = await Promise.all(files.map((f) => downloader.isDownloaded(f.url)));
      present.forEach((p, i) => p && done.add(files[i]!.url));
      if (present.every(Boolean)) set({ status: 'ready' });
      else if (state.status === 'ready') set({ status: 'absent' });
    },
    start: () => {
      if (state.status === 'ready' || wanted) return;
      wanted = true;
      unsubscribe = conditions.subscribe(onChange);
      void run();
    },
    remove: async () => {
      wanted = false;
      stopWatching();
      const stopping = transfer;
      running?.abort();
      running = null;
      // A stopped transfer may still write its partial file once more while it settles.
      await stopping?.catch(() => {});
      for (const f of files) await downloader.remove(f.url);
      done.clear();
      fraction.clear();
      set({ status: 'absent' });
    },
  };
}
