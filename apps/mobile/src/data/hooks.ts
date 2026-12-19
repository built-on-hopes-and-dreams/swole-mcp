/**
 * The read API screens use (build spec §6.5): synchronous reads of the mirror (and the attached
 * catalogue) that re-run when a table they read changes. A commit, a pulled page, a catalogue
 * release or an acknowledgement names the tables it touched, so every open screen follows changes
 * from anywhere (an agent over MCP, another phone) the moment they land, with no per-screen wiring.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { AggregateName, DomainOf, Order, Rec, Where } from '@swole/shared';
import type { Engine, RejectedChange, SyncStatus } from './engine';
import { keptFor, liveDraftState, type LiveDraftState } from './liveDraft';

/**
 * Reads with `read` and re-renders when any of `tables` changes. `read` must be cheap. `gate`, when
 * given, narrows that: a change re-reads (and re-renders) only when `gate()` answers something new
 * (the finished workouts' revision, so history doesn't follow the running workout's ticks).
 */
export function useLocal<T>(engine: Engine, tables: readonly string[], read: () => T, deps: readonly unknown[] = [], gate?: () => string | number): T {
  const key = tables.join(',');
  const subscribe = useMemo(() => (fn: () => void) => engine.subscribe(tables, fn), [engine, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const version = useSyncExternalStore(subscribe, gate ?? (() => engine.version(tables)));
  return useMemo(read, [engine, version, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** The owner's rows of one table (name `owner_id` for the catalogue's), kept live. */
export function useRows(engine: Engine, table: string, where: Where = {}, order: Order = [], limit?: number): Rec[] {
  const deps = [table, JSON.stringify(where), JSON.stringify(order), limit];
  return useLocal(engine, [table], () => engine.read(table, where, order, limit), deps);
}

/** One aggregate (a template, a workout, a routine…) as its domain object with its stored root row, kept live. */
export function useAggregate<A extends AggregateName>(
  engine: Engine,
  a: A,
  key: Rec | null,
  tables: readonly string[],
  o: { owner?: string } = {},
): { value: DomainOf<A>; root: Rec } | null {
  return useLocal(engine, tables, () => (key ? engine.aggregate(a, key, o) : null), [a, JSON.stringify(key), o.owner]);
}

/** How syncing stands (pending, waiting, refused, update needed), kept live. */
export function useSyncStatus(engine: Engine): SyncStatus {
  return useLocal(engine, ['_pending', '_rejected', '_status'], () => engine.status());
}

/** The "Couldn't sync" list. */
export function useRejected(engine: Engine): RejectedChange[] {
  return useLocal(engine, ['_rejected'], () => engine.rejected());
}

/**
 * An editor's draft of a saved root, kept live (liveDraft.ts). Re-renders when the root changes;
 * reloads a draft with no changes by itself (`reload` is called); otherwise returns the state for the
 * screen to show, with `keep` for "keep mine".
 */
export function useLiveDraft(
  engine: Engine,
  opts: { root: string; key: Rec | null; base: string | null; dirty: boolean; reload: () => void },
): { state: LiveDraftState; keep: () => void } {
  const { root, key, base, dirty, reload } = opts;
  const k = JSON.stringify(key);
  const stored = useLocal(
    engine,
    [root],
    () => {
      if (!key) return { row: null, foreign: null };
      const [row] = engine.read(root, key as Where, [], 1);
      return { row: row ? { version: String(row.version), deleted: row.archived_at != null } : null, foreign: engine.foreignVersion(root, key)?.version.toString() ?? null };
    },
    [root, k],
  );
  const [kept, setKept] = useState<{ base: string | null; version: string | null }>({ base, version: null });
  // A new base (reloaded, saved, another root) forgets what was kept over the old one.
  const keptVersion = kept.base === base ? kept.version : null;
  const state = liveDraftState({ base, kept: keptVersion, stored: stored.row, foreign: stored.foreign, dirty });
  const reloadNow = state.kind === 'reload';
  useEffect(() => {
    if (reloadNow) reload();
  }, [reloadNow, stored.row?.version]); // eslint-disable-line react-hooks/exhaustive-deps
  return { state, keep: () => setKept({ base, version: keptFor(state) }) };
}
