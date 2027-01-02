import { useSyncExternalStore } from 'react';
import Storage from 'expo-sqlite/kv-store';
import { ASSISTANT_MODEL, EMBEDDING_MODEL } from '@swole/shared';
import { wifiWhileOpen } from './conditions';
import { createModelDownload, type DownloadState, type ModelDownload, type ModelFile } from './download';
import { nativeDownloader } from './native';

/**
 * The two on-device models that fill in new exercises and read described meals (ADR 0027); searching needs neither
 * (ADR 0118). Files are per phone, not per user. Both download on Wi-Fi once the user turns the assistant on in Profile >
 * Assistant, and go with it.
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
  assistant: Math.round([...FILES.assistant, ...FILES.meaning].reduce((s, f) => s + f.bytes, 0) / 1e6),
};

/** Remembers that a download was asked for, so it carries on after the app restarts. */
const wantedKey = (kind: ModelKind) => `models.${kind}.wanted`;
/** The assistant picks muscles and foods with the meaning model's help: one comes and goes with the other. */
const TOGETHER: Record<ModelKind, readonly ModelKind[]> = { assistant: ['assistant', 'meaning'], meaning: ['meaning'] };

const downloads = new Map<ModelKind, ModelDownload>();
/** Whether the files on the phone could be looked at, once they were. */
const checked = new Map<ModelKind, Promise<boolean>>();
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
    checked.set(
      kind,
      made.refresh().then(
        () => (kind === 'assistant' && resume(), true),
        () => (resume(), false),
      ),
    );
    // Each comes with the other: the assistant says whether the meaning model is wanted, once the phone's disk has answered for both.
    if (kind === 'assistant') {
      downloadOf('meaning');
      void Promise.all(checked.values()).then((ok) => ok.every(Boolean) && settle(made));
    } else downloadOf('assistant');
    made.subscribe((s) => {
      if (s.status === 'ready') Storage.removeItemSync(wantedKey(kind));
    });
    d = made;
  }
  return d;
}

/**
 * The meaning model comes and goes with the assistant. It used to download by itself on the first search, and could be removed
 * alone: a phone left either way is put right here, once the assistant's own files are known.
 */
function settle(assistant: ModelDownload): void {
  const wanted = assistant.getState().status === 'ready' || Storage.getItemSync(wantedKey('assistant')) === '1';
  if (!wanted) void remove('meaning');
  else if (downloadOf('meaning')?.getState().status !== 'ready') start('meaning');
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

const wholes = new Map<ModelKind, ModelState>();
/** Where the models that come together stand as one: the first that isn't ready says how, and how far is counted over all of them. */
function wholeOf(kind: ModelKind): ModelState {
  const parts = TOGETHER[kind].map((k) => ({ bytes: FILES[k].reduce((s, f) => s + f.bytes, 0), state: stateOf(k, downloadOf(k)) }));
  const first = parts.find((p) => p.state.status !== 'ready')?.state ?? parts[0]!.state;
  if (!('progress' in first) || parts.length === 1) return first;
  const there = (s: ModelState) => (s.status === 'ready' ? 1 : 'progress' in s ? s.progress : 0);
  const state = { ...first, progress: parts.reduce((s, p) => s + p.bytes * there(p.state), 0) / parts.reduce((s, p) => s + p.bytes, 0) };
  const last = wholes.get(kind);
  // The same object while nothing changed, as React asks.
  if (last && 'progress' in last && last.status === state.status && last.progress === state.progress) return last;
  wholes.set(kind, state);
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
  remove: () => Promise<void>;
}

function start(kind: ModelKind): void {
  const d = downloadOf(kind);
  if (!d) return;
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
}
async function remove(kind: ModelKind): Promise<void> {
  Storage.removeItemSync(wantedKey(kind));
  await downloadOf(kind)?.remove();
}

export function useModel(kind: ModelKind): ModelControl {
  const d = downloadOf(kind);
  const state = useSyncExternalStore(
    (fn) => {
      const off = TOGETHER[kind].map((k) => downloadOf(k)?.subscribe(fn));
      failureListeners.add(fn);
      return () => {
        off.forEach((stop) => stop?.());
        failureListeners.delete(fn);
      };
    },
    () => wholeOf(kind),
  );
  return {
    available: d !== null,
    state,
    start: () => TOGETHER[kind].forEach(start),
    remove: async () => void (await Promise.all(TOGETHER[kind].map(remove))),
  };
}
