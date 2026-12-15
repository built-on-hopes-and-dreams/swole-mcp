import { useSyncExternalStore } from 'react';
import Storage from 'expo-sqlite/kv-store';
import { ASSISTANT_MODEL, EMBEDDING_MODEL } from '@swole/shared';
import { wifiWhileOpen } from './conditions';
import { createModelDownload, type DownloadState, type ModelDownload, type ModelFile } from './download';
import { nativeDownloader } from './native';

/**
 * The two on-device search models (ADR 0027). Files are per phone, not per user. The meaning model
 * downloads on Wi-Fi from the first search (the user's choice, Dec 14); the assistant only when the
 * user turns it on in Profile > Search, and is off by default until measured on a mid-tier phone.
 * Sizes are rough and only weight the progress bar.
 */
export type ModelKind = 'meaning' | 'assistant';

const FILES: Record<ModelKind, ModelFile[]> = {
  meaning: [
    { url: EMBEDDING_MODEL.modelUrl, bytes: 23_000_000 },
    { url: EMBEDDING_MODEL.tokenizerUrl, bytes: 700_000 },
  ],
  assistant: [
    { url: ASSISTANT_MODEL.modelUrl, bytes: 398_000_000 },
    { url: ASSISTANT_MODEL.tokenizerUrl, bytes: 11_000_000 },
    { url: ASSISTANT_MODEL.tokenizerConfigUrl, bytes: 10_000 },
  ],
};

export const MODEL_SIZE_MB: Record<ModelKind, number> = {
  meaning: Math.round(FILES.meaning.reduce((s, f) => s + f.bytes, 0) / 1e6),
  assistant: Math.round(FILES.assistant.reduce((s, f) => s + f.bytes, 0) / 1e6),
};

/** Remembers that a download was asked for, so it carries on after the app restarts. */
const wantedKey = (kind: ModelKind) => `models.${kind}.wanted`;
/** The user removed it: searching doesn't download it again until they ask. */
const removedKey = (kind: ModelKind) => `models.${kind}.removed`;

const downloads = new Map<ModelKind, ModelDownload>();
function downloadOf(kind: ModelKind): ModelDownload | null {
  if (!nativeDownloader) return null;
  let d = downloads.get(kind);
  if (!d) {
    const made = createModelDownload(FILES[kind], nativeDownloader, wifiWhileOpen);
    downloads.set(kind, made);
    const resume = () => {
      if (made.getState().status !== 'ready' && Storage.getItemSync(wantedKey(kind)) === '1') made.start();
    };
    // If the disk check fails, still resume a wanted download: it checks each file again and
    // shows a failure the settings line can retry.
    void made.refresh().then(resume, resume);
    made.subscribe((s) => {
      if (s.status === 'ready') Storage.removeItemSync(wantedKey(kind));
    });
    d = made;
  }
  return d;
}

const NONE: DownloadState = { status: 'absent' };

/**
 * Where a model stands for the settings line: its download, or `unusable` when the files are on
 * the phone but the model failed to load from them (a damaged file). Trying again downloads it anew.
 */
export type ModelState = DownloadState | { status: 'unusable' };

/** Failed loads on the files now on the phone: the first Try again loads them again, the next downloads them anew. */
const loadFailures = new Map<ModelKind, { error: string; count: number }>();
const redownloading = new Set<ModelKind>();
const loadRetries = new Map<ModelKind, () => void>();
/** `loaded.ts` registers how to load a model's files again. */
export function setLoadRetry(kind: ModelKind, retry: () => void): void {
  loadRetries.set(kind, retry);
}
const failureListeners = new Set<() => void>();
/** Called by `loaded.ts` when a ready model fails to load (or with null once it is gone again). */
export function reportLoadFailure(kind: ModelKind, error: string | null): void {
  if (error === null) {
    if (!loadFailures.delete(kind)) return;
  } else loadFailures.set(kind, { error, count: (loadFailures.get(kind)?.count ?? 0) + 1 });
  failureListeners.forEach((f) => f());
}

const snapshots = new Map<ModelKind, { base: DownloadState; failed: boolean; state: ModelState }>();
function stateOf(kind: ModelKind, d: ModelDownload | null): ModelState {
  const base = d?.getState() ?? NONE;
  const failed = base.status === 'ready' && loadFailures.has(kind);
  const cached = snapshots.get(kind);
  if (cached && cached.base === base && cached.failed === failed) return cached.state;
  const state: ModelState = failed ? { status: 'unusable' } : base;
  snapshots.set(kind, { base, failed, state });
  return state;
}

/** Whether a model's files are on the phone, for `loaded.ts`; null when this build has no models. */
export function modelFiles(kind: ModelKind): { isReady: () => boolean; subscribe: (fn: () => void) => () => void } | null {
  const d = downloadOf(kind);
  return d && { isReady: () => d.getState().status === 'ready', subscribe: (fn) => d.subscribe(() => fn()) };
}

export interface ModelControl {
  /** False when this build has no on-device models. */
  available: boolean;
  state: ModelState;
  start: () => void;
  /** The meaning model's first-search download: skipped once the user has removed it. */
  startUnlessRemoved: () => void;
  remove: () => Promise<void>;
}

export function useModel(kind: ModelKind): ModelControl {
  const d = downloadOf(kind);
  const state = useSyncExternalStore(
    (fn) => {
      const off = d?.subscribe(fn);
      failureListeners.add(fn);
      return () => {
        off?.();
        failureListeners.delete(fn);
      };
    },
    () => stateOf(kind, d),
  );
  return {
    available: d !== null,
    state,
    start: () => {
      if (!d) return;
      Storage.removeItemSync(removedKey(kind));
      Storage.setItemSync(wantedKey(kind), '1');
      // Files on the phone that failed to load: load them again first (the failure may have been
      // memory), and download them anew only after a second failure (once, however often tapped).
      if (stateOf(kind, d).status === 'unusable') {
        const retry = loadRetries.get(kind);
        if ((loadFailures.get(kind)?.count ?? 0) < 2 && retry) return retry();
        if (redownloading.has(kind)) return;
        redownloading.add(kind);
        const again = () => {
          redownloading.delete(kind);
          d.start();
        };
        void d.remove().then(again, again);
      } else d.start();
    },
    startUnlessRemoved: () => {
      if (!d || Storage.getItemSync(removedKey(kind)) === '1') return;
      Storage.setItemSync(wantedKey(kind), '1');
      d.start();
    },
    remove: async () => {
      Storage.removeItemSync(wantedKey(kind));
      Storage.setItemSync(removedKey(kind), '1');
      await d?.remove();
    },
  };
}
