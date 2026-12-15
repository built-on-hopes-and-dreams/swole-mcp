import { useSyncExternalStore } from 'react';
import type { ModelKind } from './registry';

/**
 * How long each on-device model takes on this phone, measured while the app is open (kept in memory
 * only), so its speed can be judged before the assistant is turned on by default (ADR 0027). A run
 * is timed around the model call alone, not the wait behind an earlier call. For meaning search a
 * run is one embedding: a search makes one, and so does saving an exercise or the agreement check. Only finished runs
 * count: a search answer that was stopped part-way is left out.
 */
export interface ModelRun {
  ms: number;
  /** Assistant only: from the start of the answer to its first token. */
  firstTokenMs?: number;
  /** Assistant only: tokens written. */
  tokens?: number;
}
export interface ModelTimings {
  loadMs: number | null;
  /** The newest last, at most KEEP_RUNS. */
  runs: readonly ModelRun[];
}

export const KEEP_RUNS = 20;
const EMPTY: ModelTimings = { loadMs: null, runs: [] };

export function createTimingStore() {
  const timings = new Map<ModelKind, ModelTimings>();
  const listeners = new Set<() => void>();
  const set = (kind: ModelKind, next: ModelTimings) => {
    timings.set(kind, next);
    listeners.forEach((fn) => fn());
  };
  const get = (kind: ModelKind) => timings.get(kind) ?? EMPTY;
  return {
    get,
    subscribe: (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn)),
    recordLoad: (kind: ModelKind, ms: number) => set(kind, { ...get(kind), loadMs: ms }),
    /** The model's files were removed: its times no longer describe what is on the phone. */
    clear: (kind: ModelKind) => {
      if (timings.has(kind)) {
        timings.delete(kind);
        listeners.forEach((fn) => fn());
      }
    },
    recordRun: (kind: ModelKind, run: ModelRun) => set(kind, { ...get(kind), runs: [...get(kind).runs, run].slice(-KEEP_RUNS) }),
  };
}

const store = createTimingStore();
export const recordLoad = store.recordLoad;
export const recordRun = store.recordRun;
export const clearTimings = store.clear;
export const useModelTimings = (kind: ModelKind): ModelTimings => useSyncExternalStore(store.subscribe, () => store.get(kind));

/** Times `work` and passes the milliseconds to `done` when it succeeds. */
export async function timed<T>(work: () => Promise<T>, done: (ms: number) => void): Promise<T> {
  const start = performance.now();
  const value = await work();
  done(performance.now() - start);
  return value;
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function formatMs(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** The settings line's timing sentence, or null before the model has loaded once since the app opened. */
export function timingLine(kind: ModelKind, t: ModelTimings): string | null {
  if (t.loadMs == null) return null;
  const parts = [`Loaded in ${formatMs(t.loadMs)}`];
  const n = t.runs.length;
  const typical = median(t.runs.map((r) => r.ms));
  if (typical == null) {
    parts.push(kind === 'meaning' ? 'nothing embedded yet' : 'no answers timed yet');
  } else if (kind === 'meaning') {
    parts.push(`one embedding takes ${formatMs(typical)} (middle of the last ${n}; a search makes one)`);
  } else {
    const first = median(t.runs.flatMap((r) => (r.firstTokenMs == null ? [] : [r.firstTokenMs])));
    const rates = median(t.runs.flatMap((r) => (r.tokens != null && r.tokens > 1 && r.firstTokenMs != null && r.ms > r.firstTokenMs ? [(r.tokens - 1) / ((r.ms - r.firstTokenMs) / 1000)] : [])));
    parts.push(`an answer takes ${formatMs(typical)} (middle of the last ${n})`);
    if (first != null) parts.push(`first token after ${formatMs(first)}`);
    if (rates != null) parts.push(`${rates.toFixed(1)} tokens a second`);
  }
  return `${parts.join(', ')}.`;
}
