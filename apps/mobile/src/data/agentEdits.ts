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
  /** A pulled record was stored over `before` (applyOwnRecords' onApplied). */
  applied(record: SyncRecord, before: unknown): void;
  get(entity: SyncEntity, id: string): AgentEditView;
  subscribe(entity: SyncEntity, id: string, fn: () => void): () => void;
}

type Timer = ReturnType<typeof setTimeout>;

export function createAgentEdits(deps: {
  /** The stored version of the user's record (ownRowVersion), null when the phone has none. */
  versionOf: (entity: SyncEntity, id: string) => string | null;
  setTimeout?: (fn: () => void, ms: number) => Timer;
  clearTimeout?: (t: Timer) => void;
}): AgentEdits {
  const later = deps.setTimeout ?? setTimeout;
  const cancel = deps.clearTimeout ?? clearTimeout;
  const views = new Map<string, AgentEditView>();
  const timers = new Map<string, { editing?: Timer; edit?: Timer }>();
  const listeners = new Map<string, Set<() => void>>();
  let next = 0;

  const keyOf = (entity: SyncEntity, id: string) => `${entity}:${id}`;
  const set = (key: string, patch: Partial<AgentEditView>) => {
    const view = { ...(views.get(key) ?? NO_AGENT_EDIT), ...patch };
    if (!view.editing && !view.edit && !view.latestBy) views.delete(key);
    else views.set(key, view);
    listeners.get(key)?.forEach((fn) => fn());
  };
  const arm = (key: string, which: 'editing' | 'edit', ms: number) => {
    const t = timers.get(key) ?? {};
    if (t[which]) cancel(t[which]);
    t[which] = later(() => {
      delete t[which];
      set(key, { [which]: null });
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
        const key = keyOf(d.entity, d.id);
        set(key, { editing: p.by });
        arm(key, 'editing', EDITING_TIMEOUT_MS);
      }
    },
    applied(record, before) {
      const key = keyOf(record.entity, record.id);
      const view = views.get(key);
      if (view?.editing) disarm(key, 'editing');
      if (!record.by) {
        set(key, { editing: null, latestBy: null });
        return;
      }
      set(key, { editing: null, latestBy: record.by, edit: { by: record.by, paths: diffPaths(before, record.deleted ? null : record.doc), key: ++next } });
      arm(key, 'edit', TAG_MS);
    },
    get: (entity, id) => views.get(keyOf(entity, id)) ?? NO_AGENT_EDIT,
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
