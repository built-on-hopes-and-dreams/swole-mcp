import type { LivePayload, SyncEntity, SyncRecord } from '@swole/shared';
import { sameVersion } from './liveDraft';

/**
 * What an agent is doing to the user's documents, for the screens that show them (ADR 0030):
 * "<agent> is editing" from the API's hint just before its commit, then, once the change lands in
 * a pull, which fields it changed and who changed it. In memory only: it is about the moment.
 *
 * RN-free: the clock and timers come in, so tests drive them.
 */

/** How long a changed field glows before it fades back. */
export const FLASH_MS = 1_600;
/** How long "<agent> edited" stays by the changed field. */
export const TAG_MS = 4_000;
/** How long "<agent> is editing" waits for the change to land before it gives up (a refused write sends no change). */
export const EDITING_TIMEOUT_MS = 10_000;

export interface AgentEdit {
  by: string;
  /** Paths of what changed (diffPaths), in document order. */
  paths: readonly string[];
  /** New for every change, so a screen can tell two changes by the same agent apart. */
  key: number;
  /** The change made the document (the phone had no live version of it): "added", not "edited". */
  added: boolean;
  /** When the phone stored it (ms), so a view drawn from a server read can tell whether its read is newer. */
  at: number;
}
export interface AgentEditView {
  /** The agent editing this document now, if any. */
  editing: string | null;
  /** The agent's last change to it, for TAG_MS. */
  edit: AgentEdit | null;
  /** Who made the last version pulled since the app started: an agent's name, null for the user. Kept. */
  latestBy: string | null;
}
export const NO_AGENT_EDIT: AgentEditView = Object.freeze({ editing: null, edit: null, latestBy: null });

export interface AgentEdits {
  /** The API's hint (live 'editing' event). */
  hint(p: LivePayload<'editing'>): void;
  /**
   * A pulled record was stored over `before` (applyOwnRecords' onApplied). `quiet` (a first pull:
   * old versions, not edits happening now) ends "is editing" and "is adding" but lights nothing.
   */
  applied(record: SyncRecord, before: unknown, quiet: boolean): void;
  get(entity: SyncEntity, id: string): AgentEditView;
  subscribe(entity: SyncEntity, id: string, fn: () => void): () => void;
  /** Documents of this kind an agent is creating now (no version on the phone yet), for a list to show. */
  adding(entity: SyncEntity): readonly AgentAdding[];
  subscribeAdding(entity: SyncEntity, fn: () => void): () => void;
}
export interface AgentAdding {
  id: string;
  by: string;
}
const NO_ADDING: readonly AgentAdding[] = Object.freeze([]);

type Timer = ReturnType<typeof setTimeout>;

export function createAgentEdits(deps: {
  /** The stored version of the user's record (ownRowVersion), null when the phone has none. */
  versionOf: (entity: SyncEntity, id: string) => string | null;
  setTimeout?: (fn: () => void, ms: number) => Timer;
  clearTimeout?: (t: Timer) => void;
  now?: () => number;
}): AgentEdits {
  const later = deps.setTimeout ?? setTimeout;
  const cancel = deps.clearTimeout ?? clearTimeout;
  const now = deps.now ?? Date.now;
  const views = new Map<string, AgentEditView>();
  const timers = new Map<string, { editing?: Timer; edit?: Timer }>();
  const listeners = new Map<string, Set<() => void>>();
  // New documents being made, by kind: the list a screen reads (a new array on each change).
  const adds = new Map<SyncEntity, readonly AgentAdding[]>();
  const addListeners = new Map<SyncEntity, Set<() => void>>();
  let next = 0;

  const keyOf = (entity: SyncEntity, id: string) => `${entity}:${id}`;
  const setAdding = (entity: SyncEntity, id: string, by: string | null) => {
    const now = adds.get(entity) ?? NO_ADDING;
    if (by === null && !now.some((a) => a.id === id)) return;
    const rest = now.filter((a) => a.id !== id);
    adds.set(entity, by === null ? rest : [...rest, { id, by }]);
    addListeners.get(entity)?.forEach((fn) => fn());
  };
  const set = (entity: SyncEntity, id: string, patch: Partial<AgentEditView>) => {
    const key = keyOf(entity, id);
    const view = { ...(views.get(key) ?? NO_AGENT_EDIT), ...patch };
    if (!view.editing && !view.edit && !view.latestBy) views.delete(key);
    else views.set(key, view);
    if (patch.editing === null) setAdding(entity, id, null);
    listeners.get(key)?.forEach((fn) => fn());
  };
  const arm = (entity: SyncEntity, id: string, which: 'editing' | 'edit', ms: number) => {
    const key = keyOf(entity, id);
    const t = timers.get(key) ?? {};
    if (t[which]) cancel(t[which]);
    t[which] = later(() => {
      delete t[which];
      set(entity, id, { [which]: null });
    }, ms);
    timers.set(key, t);
  };
  const disarm = (key: string, which: 'editing' | 'edit') => {
    const t = timers.get(key)?.[which];
    if (t) cancel(t);
    delete timers.get(key)?.[which];
  };

  return {
    hint(p) {
      for (const d of p.docs) {
        // A hint that arrives after its change (or for a version the phone doesn't hold) is old news.
        if (!sameVersion(deps.versionOf(d.entity, d.id), d.base)) continue;
        set(d.entity, d.id, { editing: p.by });
        if (d.base === null) setAdding(d.entity, d.id, p.by);
        arm(d.entity, d.id, 'editing', EDITING_TIMEOUT_MS);
      }
    },
    applied(record, before, quiet) {
      const { entity, id } = record;
      if (views.get(keyOf(entity, id))?.editing) disarm(keyOf(entity, id), 'editing');
      if (quiet) {
        set(entity, id, { editing: null });
        return;
      }
      if (!record.by) {
        set(entity, id, { editing: null, latestBy: null });
        return;
      }
      const after = record.deleted ? null : record.doc;
      const edit = { by: record.by, paths: diffPaths(before, after), key: ++next, added: before == null && after != null, at: now() };
      set(entity, id, { editing: null, latestBy: record.by, edit });
      arm(entity, id, 'edit', TAG_MS);
    },
    get: (entity, id) => views.get(keyOf(entity, id)) ?? NO_AGENT_EDIT,
    adding: (entity) => adds.get(entity) ?? NO_ADDING,
    subscribeAdding(entity, fn) {
      const fns = addListeners.get(entity) ?? new Set();
      addListeners.set(entity, fns);
      fns.add(fn);
      return () => {
        fns.delete(fn);
        if (fns.size === 0) addListeners.delete(entity);
      };
    },
    subscribe(entity, id, fn) {
      const key = keyOf(entity, id);
      const set = listeners.get(key) ?? new Set();
      listeners.set(key, set);
      set.add(fn);
      return () => {
        set.delete(fn);
        if (set.size === 0) listeners.delete(key);
      };
    },
  };
}


const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const idOf = (v: unknown): string | null => (isObject(v) && typeof v.id === 'string' ? v.id : null);
const join = (path: string, k: string) => (path ? `${path}/${k}` : k);

/**
 * Where two versions of a document differ, as paths of keys joined by "/" ('' is the whole
 * document: one was missing). A list whose items all carry a string `id` is matched by id and the
 * id is the path step, so adding, removing or moving one exercise marks that one and not every
 * exercise after it. Other lists are matched by position.
 */
export function diffPaths(before: unknown, after: unknown): string[] {
  const out: string[] = [];
  walk(before, after, '', out);
  return out;
}

function walk(a: unknown, b: unknown, path: string, out: string[]): void {
  if (a === b) return;
  if (isObject(a) && isObject(b)) {
    const keys = [...Object.keys(b), ...Object.keys(a).filter((k) => !(k in b))];
    for (const k of keys) walk(a[k], b[k], join(path, k), out);
    return;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    const ids = a.every((x) => idOf(x) !== null) && b.every((x) => idOf(x) !== null);
    if (!ids) {
      for (let i = 0; i < Math.max(a.length, b.length); i++) walk(a[i], b[i], join(path, String(i)), out);
      return;
    }
    const old = new Map(a.map((x) => [idOf(x)!, x] as const));
    const now = new Set(b.map((x) => idOf(x)!));
    const kept = b.map((x) => idOf(x)!).filter((id) => old.has(id));
    const keptBefore = a.map((x) => idOf(x)!).filter((id) => now.has(id));
    for (const x of b) {
      const id = idOf(x)!;
      // A moved item is a change of its own, even with the same contents.
      if (old.has(id) && kept.indexOf(id) !== keptBefore.indexOf(id)) out.push(join(path, id));
      else walk(old.get(id), x, join(path, id), out);
    }
    for (const x of a) if (!now.has(idOf(x)!)) out.push(join(path, idOf(x)!));
    return;
  }
  out.push(path);
}

/** Whether a field at `mark` is touched by a change at `changed`: the same, inside it, or around it. */
export const touches = (mark: string, changed: string) =>
  mark === '' || changed === '' || mark === changed || changed.startsWith(`${mark}/`) || mark.startsWith(`${changed}/`);

/**
 * The field that should carry the "<agent> edited" tag: of the marked fields on screen, the one
 * closest to the first change that any of them shows (the field itself or the nearest one around
 * it; for a change around several fields, such as a new exercise, the first field inside it).
 * Null when no marked field shows a change.
 */
export function tagHolder(marks: readonly string[], paths: readonly string[]): string | null {
  for (const p of paths) {
    let around: string | null = null;
    for (const m of marks) if ((m === '' || m === p || p.startsWith(`${m}/`)) && (around === null || m.length > around.length)) around = m;
    if (around !== null) return around;
    const inside = marks.find((m) => p === '' || m.startsWith(`${p}/`));
    if (inside !== undefined) return inside;
  }
  return null;
}

/**
 * What one screen shows of an agent's changes. An editor with unsaved changes (`hold`) doesn't
 * light up fields the user is editing: the change waits, shows if they press "Load it"
 * (`replay`), and is dropped if they keep their own (`release`).
 */
export interface ShownEdit {
  shown: AgentEdit | null;
  held: AgentEdit | null;
  /** The last change handled, so one change shows once. */
  seen: number;
}
export const NO_SHOWN_EDIT: ShownEdit = Object.freeze({ shown: null, held: null, seen: 0 });
export const shownOnEdit = (s: ShownEdit, edit: AgentEdit | null, hold: boolean): ShownEdit => {
  if (!edit || edit.key === s.seen) return s;
  return hold ? { ...s, held: edit, seen: edit.key } : { shown: edit, held: null, seen: edit.key };
};
export const shownReplay = (s: ShownEdit): ShownEdit => (s.held ? { ...s, shown: s.held, held: null } : s);
export const shownRelease = (s: ShownEdit): ShownEdit => (s.held ? { ...s, held: null } : s);
export const shownExpire = (s: ShownEdit, key: number): ShownEdit => (s.shown?.key === key ? { ...s, shown: null } : s);
