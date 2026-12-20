/**
 * Read-only commands as live screen data (lifestyle 2.10): `get_day`, `list_body`, `list_sleep`,
 * `get_nutrition_plan` and `calculate_targets` keep their rules in the shared handlers (one source
 * per rule), and a screen shows their output. A query runs on the mirror (Engine.query), remembers
 * the tables it read and runs again when one of them changes, from anywhere (an agent over MCP,
 * another phone, this screen's own command). Answers are kept per engine, so a day opened before
 * shows on its first frame and a new one shows its skeleton for the one read (ADR 0003).
 */
import { useCallback, useSyncExternalStore } from 'react';
import { CommandError, type CommandInput, type CommandName, type CommandOutput } from '@swole/shared';
import type { Engine } from './engine';

/** Answers kept per engine once no screen shows them (the days either side of today, recent foods). */
export const QUERY_CACHE_SIZE = 48;

export interface QueryState<O> {
  data: O | null;
  /** The handler's refusal (a calculator missing a fact): the screen says what is missing. */
  error: CommandError | null;
}

interface Entry {
  state: QueryState<unknown>;
  tables: string[];
  /** engine.version(tables) when the answer was read; a different value means it is stale. */
  readAt: string | null;
  listeners: Set<() => void>;
  stopFollowing: (() => void) | null;
  running: boolean;
  again: boolean;
}

const EMPTY: QueryState<never> = Object.freeze({ data: null, error: null });

export interface QueryCache {
  /** The answer on screen now (stale answers stay until the new one is read). */
  get(key: string): QueryState<unknown>;
  subscribe(key: string, name: string, input: unknown, fn: () => void): () => void;
  /** Reads again now (tests; a screen that must not wait for a table change). */
  refresh(key: string, name: string, input: unknown): Promise<void>;
}

const caches = new WeakMap<Engine, QueryCache>();

/** The engine's query cache (one per engine: a signed-out account's answers go with its engine). */
export function queryCache(engine: Engine): QueryCache {
  let c = caches.get(engine);
  if (!c) caches.set(engine, (c = createQueryCache(engine)));
  return c;
}

export const queryKey = (name: string, input: unknown) => `${name}:${JSON.stringify(input)}`;

export function createQueryCache(engine: Engine, size = QUERY_CACHE_SIZE): QueryCache {
  const entries = new Map<string, Entry>();
  const entry = (key: string): Entry => {
    let e = entries.get(key);
    if (!e) {
      e = { state: EMPTY, tables: [], readAt: null, listeners: new Set(), stopFollowing: null, running: false, again: false };
      entries.set(key, e);
    }
    return e;
  };
  /** Forgets the oldest answers no screen shows, beyond `size`. */
  const trim = () => {
    if (entries.size <= size) return;
    for (const [k, e] of entries) {
      if (entries.size <= size) break;
      if (!e.listeners.size && !e.running) entries.delete(k);
    }
  };
  const follow = (e: Entry, key: string, name: string, input: unknown) => {
    e.stopFollowing?.();
    e.stopFollowing = e.tables.length ? engine.subscribe(e.tables, () => void read(key, name, input)) : null;
  };
  const read = async (key: string, name: string, input: unknown): Promise<void> => {
    const e = entry(key);
    if (e.running) {
      e.again = true;
      return;
    }
    e.running = true;
    try {
      do {
        e.again = false;
        try {
          const r = await engine.query(name, input);
          e.state = { data: r.output, error: null };
          const moved = r.tables.join(',') !== e.tables.join(',');
          e.tables = r.tables;
          e.readAt = engine.version(r.tables);
          if (moved && e.listeners.size) follow(e, key, name, input);
        } catch (err) {
          if (!(err instanceof CommandError)) throw err;
          e.state = { data: null, error: err };
        }
        e.listeners.forEach((fn) => fn());
      } while (e.again);
    } finally {
      e.running = false;
    }
  };
  return {
    get: (key) => entries.get(key)?.state ?? EMPTY,
    subscribe(key, name, input, fn) {
      const e = entry(key);
      e.listeners.add(fn);
      if (e.listeners.size === 1) {
        follow(e, key, name, input);
        // Changed while no screen showed it (or never read): read now.
        if (e.readAt === null || e.readAt !== engine.version(e.tables)) void read(key, name, input);
      }
      return () => {
        e.listeners.delete(fn);
        if (!e.listeners.size) {
          e.stopFollowing?.();
          e.stopFollowing = null;
          trim();
        }
      };
    },
    refresh: (key, name, input) => read(key, name, input),
  };
}

/**
 * A read-only command's output on the mirror, kept live. `input` null: nothing to read yet. The data
 * object stays the same between reads that answer the same thing only when the handler builds it the
 * same; screens memo on its parts.
 */
export function useQuery<N extends CommandName>(engine: Engine, name: N, input: CommandInput<N> | null): QueryState<CommandOutput<N>> {
  const key = input === null ? null : queryKey(name, input);
  const cache = queryCache(engine);
  const subscribe = useCallback((fn: () => void) => (key ? cache.subscribe(key, name, input, fn) : () => {}), [cache, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const state = useSyncExternalStore(subscribe, () => (key ? cache.get(key) : EMPTY));
  return state as QueryState<CommandOutput<N>>;
}
