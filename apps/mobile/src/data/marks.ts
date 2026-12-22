/**
 * Live marks (ADR 0030, build spec §6.5): what an agent is doing to the user's data, for the screens
 * that show it. "<agent> is editing" comes from the API's hint just before its commit; once the change
 * lands in a pull, the rows it wrote, the columns it changed and who made it come from the change log
 * (`by` and `cols` on each pulled row), so nothing diffs documents. Marks are kept per aggregate root
 * as the live signal names it: the root table and its key without the owner (`docId`). In memory only:
 * they are about the moment.
 *
 * RN-free: the clock and timers come in, so tests drive them.
 */
import { registered, type LivePayload, type Rec } from '@swole/shared';
import type { AppliedRow } from './engine';
import { keyColumns } from './rows';

/** How long a changed field glows before it fades back. */
export const FLASH_MS = 1_600;
/** How long "<agent> edited" stays by the changed field. */
export const TAG_MS = 4_000;
/** How long "<agent> is editing" waits for the change to land before it gives up (a refused write sends no change). */
export const EDITING_TIMEOUT_MS = 10_000;

/** One row a change wrote, as the change log names it. */
export interface RowChange {
  tbl: string;
  /** The row's key without owner_id. */
  key: Rec;
  op: 'insert' | 'update' | 'delete';
  /** Changed columns of an update; null for an insert or a delete. */
  cols: readonly string[] | null;
  /** The row as written (or as it was, for a delete), so a mark can name rows by a parent column. */
  row?: Rec | null;
}

export interface LiveEdit {
  by: string;
  /** The rows it wrote, in the order they were applied (parents first). */
  changes: readonly RowChange[];
  /** New for every change, so a screen can tell two changes by the same agent apart. */
  key: number;
  /** The change made the root (the phone had none): "added", not "edited". */
  added: boolean;
  /** When the phone stored it (ms), so a view drawn from a server read can tell whether its read is newer. */
  at: number;
}

export interface LiveMarkView {
  /** The agent editing this root now, if any. */
  editing: string | null;
  /** The agent's last change to it, for TAG_MS. */
  edit: LiveEdit | null;
  /** Who made the last version pulled since the app started: an agent's name, null for the user. Kept. */
  latestBy: string | null;
}
export const NO_MARK: LiveMarkView = Object.freeze({ editing: null, edit: null, latestBy: null });

export interface LiveAdding {
  id: string;
  by: string;
}
const NO_ADDING: readonly LiveAdding[] = Object.freeze([]);

/** A root as the live signal names it: its key values without the owner, joined by '/' (the owner for a root keyed by the owner alone). */
export function docId(root: string, row: Rec): string {
  const rest = keyColumns(root).filter((c) => c !== 'owner_id');
  return rest.length ? rest.map((c) => String(row[c])).join('/') : String(row.owner_id);
}
/** The root key a docId names (owner_id left out). */
export function rootKey(root: string, id: string): Rec {
  const rest = keyColumns(root).filter((c) => c !== 'owner_id');
  const parts = id.split('/');
  return Object.fromEntries(rest.map((c, i) => [c, parts[i]]));
}

/** The root a pulled row belongs to (a child names it through its root column; a settings child is the owner's). */
export function rootOf(row: Pick<AppliedRow, 'tbl' | 'key' | 'before' | 'after'>): { root: string; id: string } | null {
  const reg = registered(row.tbl);
  if (!reg.root) return { root: row.tbl, id: docId(row.tbl, row.key) };
  if (!reg.rootFk) return { root: reg.root, id: String(row.key.owner_id) };
  const src = row.after ?? row.before ?? row.key;
  const v = src[reg.rootFk];
  return v == null ? null : { root: reg.root, id: String(v) };
}

const withoutOwner = (key: Rec): Rec => Object.fromEntries(Object.entries(key).filter(([c]) => c !== 'owner_id'));

export interface LiveMarks {
  /** The API's hint (live 'editing' event). */
  hint(p: LivePayload<'editing'>): void;
  /**
   * Rows a pull applied (Engine.onApplied). `quiet` (a first sync: old versions, not edits happening
   * now) ends "is editing" and "is adding" but lights nothing. The phone's own pushes are skipped.
   */
  applied(rows: readonly AppliedRow[], o: { quiet: boolean }): void;
  get(root: string, id: string): LiveMarkView;
  subscribe(root: string, id: string, fn: () => void): () => void;
  /** Roots of this table an agent is creating now (none on the phone yet), for a list to show. */
  adding(root: string): readonly LiveAdding[];
  subscribeAdding(root: string, fn: () => void): () => void;
  /** The scope ended: every mark's timer stops. */
  dispose(): void;
}

type Timer = ReturnType<typeof setTimeout>;

export function createLiveMarks(deps: {
  /** The stored version of a root (its `version` as text), null when the phone has none. */
  versionOf: (root: string, id: string) => string | null;
  setTimeout?: (fn: () => void, ms: number) => Timer;
  clearTimeout?: (t: Timer) => void;
  now?: () => number;
}): LiveMarks {
  const later = deps.setTimeout ?? setTimeout;
  const cancel = deps.clearTimeout ?? clearTimeout;
  const now = deps.now ?? Date.now;
  const views = new Map<string, LiveMarkView>();
  const timers = new Map<string, { editing?: Timer; edit?: Timer }>();
  const listeners = new Map<string, Set<() => void>>();
  const adds = new Map<string, readonly LiveAdding[]>();
  const addListeners = new Map<string, Set<() => void>>();
  let next = 0;

  const keyOf = (root: string, id: string) => `${root}:${id}`;
  const setAdding = (root: string, id: string, by: string | null) => {
    const cur = adds.get(root) ?? NO_ADDING;
    if (by === null && !cur.some((a) => a.id === id)) return;
    const rest = cur.filter((a) => a.id !== id);
    adds.set(root, by === null ? rest : [...rest, { id, by }]);
    addListeners.get(root)?.forEach((fn) => fn());
  };
  const set = (root: string, id: string, patch: Partial<LiveMarkView>) => {
    const key = keyOf(root, id);
    const view = { ...(views.get(key) ?? NO_MARK), ...patch };
    if (!view.editing && !view.edit && !view.latestBy) views.delete(key);
    else views.set(key, view);
    if (patch.editing === null) setAdding(root, id, null);
    listeners.get(key)?.forEach((fn) => fn());
  };
  const arm = (root: string, id: string, which: 'editing' | 'edit', ms: number) => {
    const key = keyOf(root, id);
    const t = timers.get(key) ?? {};
    if (t[which]) cancel(t[which]);
    t[which] = later(() => {
      delete t[which];
      set(root, id, { [which]: null });
    }, ms);
    timers.set(key, t);
  };
  const disarm = (key: string, which: 'editing' | 'edit') => {
    const t = timers.get(key)?.[which];
    if (t) cancel(t);
    delete timers.get(key)?.[which];
  };
  const subscribeTo = (map: Map<string, Set<() => void>>, key: string, fn: () => void) => {
    const fns = map.get(key) ?? new Set();
    map.set(key, fns);
    fns.add(fn);
    return () => {
      fns.delete(fn);
      if (fns.size === 0) map.delete(key);
    };
  };

  return {
    hint(p) {
      for (const d of p.docs) {
        // A hint that arrives after its change (or for a version the phone doesn't hold) is old news.
        if (deps.versionOf(d.entity, d.id) !== d.base) continue;
        set(d.entity, d.id, { editing: p.by });
        if (d.base === null) setAdding(d.entity, d.id, p.by);
        arm(d.entity, d.id, 'editing', EDITING_TIMEOUT_MS);
      }
    },
    applied(rows, o) {
      const groups = new Map<string, { root: string; id: string; rows: AppliedRow[] }>();
      for (const r of rows) {
        if (r.own) continue;
        const at = rootOf(r);
        if (!at) continue;
        const k = keyOf(at.root, at.id);
        (groups.get(k) ?? groups.set(k, { ...at, rows: [] }).get(k)!).rows.push(r);
      }
      for (const [k, g] of groups) {
        if (views.get(k)?.editing) disarm(k, 'editing');
        if (o.quiet) {
          set(g.root, g.id, { editing: null });
          continue;
        }
        const author = g.rows.find((r) => r.by.kind === 'agent')?.by.name ?? null;
        if (!author) {
          // Another phone of the user's, or the system: the user's own work, nothing to light.
          set(g.root, g.id, { editing: null, latestBy: null });
          continue;
        }
        const changes: RowChange[] = g.rows
          // A root's version bump is how a child change shows on the root, not a change of its own.
          .filter((r) => !(r.op === 'upsert' && r.cols?.length === 1 && r.cols[0] === 'version'))
          .map((r) => ({
            tbl: r.tbl,
            key: withoutOwner(r.key),
            op: r.op === 'delete' ? 'delete' : r.before == null ? 'insert' : 'update',
            cols: r.op === 'upsert' && r.before != null ? (r.cols ?? []).filter((c) => c !== 'version') : null,
            row: r.after ?? r.before,
          }));
        const added = g.rows.some((r) => r.tbl === g.root && r.op === 'upsert' && r.before == null);
        set(g.root, g.id, { editing: null, latestBy: author, edit: { by: author, changes, key: ++next, added, at: now() } });
        arm(g.root, g.id, 'edit', TAG_MS);
      }
    },
    get: (root, id) => views.get(keyOf(root, id)) ?? NO_MARK,
    subscribe: (root, id, fn) => subscribeTo(listeners, keyOf(root, id), fn),
    adding: (root) => adds.get(root) ?? NO_ADDING,
    subscribeAdding: (root, fn) => subscribeTo(addListeners, root, fn),
    dispose: () => {
      for (const t of timers.values()) for (const timer of [t.editing, t.edit]) if (timer) cancel(timer);
      timers.clear();
    },
  };
}

// ── what a screen marks ──────────────────────────────────────────────────────────────────────────

/**
 * A field on screen: rows of a table (those whose columns have these values: their key, or a parent
 * column such as a set's instance), and optionally one column.
 */
export interface FieldMark {
  tbl: string;
  key?: Rec;
  col?: string;
}

/** Whether a change touches a marked field: the same table, a row the mark covers, and (for an update) the column. */
export function touches(mark: FieldMark, change: RowChange): boolean {
  if (mark.tbl !== change.tbl) return false;
  if (
    mark.key &&
    Object.entries(mark.key).some(([c, v]) => {
      const at = change.key[c] !== undefined ? change.key[c] : change.row?.[c];
      return at !== undefined && at !== v;
    })
  )
    return false;
  return !mark.col || change.op !== 'update' || (change.cols ?? []).includes(mark.col);
}

/**
 * The field that should carry the "<agent> edited" tag: of the marks on screen, the first one the
 * earliest change touches (a column mark before a whole-row one when both match). Null when no mark
 * on screen shows a change.
 */
export function tagHolder(marks: readonly FieldMark[], changes: readonly RowChange[]): number | null {
  for (const c of changes) {
    let best: number | null = null;
    marks.forEach((m, i) => {
      if (!touches(m, c)) return;
      if (best === null || (m.col && !marks[best]!.col)) best = i;
    });
    if (best !== null) return best;
  }
  return null;
}

/**
 * What one screen shows of an agent's changes. An editor with unsaved changes (`hold`) doesn't light
 * up fields the user is editing: the change waits, shows if they press "Load it" (`replay`), and is
 * dropped if they keep their own (`release`).
 */
export interface ShownEdit {
  shown: LiveEdit | null;
  held: LiveEdit | null;
  /** The last change handled, so one change shows once. */
  seen: number;
}
export const NO_SHOWN_EDIT: ShownEdit = Object.freeze({ shown: null, held: null, seen: 0 });
export const shownOnEdit = (s: ShownEdit, edit: LiveEdit | null, hold: boolean): ShownEdit => {
  if (!edit || edit.key === s.seen) return s;
  return hold ? { ...s, held: edit, seen: edit.key } : { shown: edit, held: null, seen: edit.key };
};
export const shownReplay = (s: ShownEdit): ShownEdit => (s.held ? { ...s, shown: s.held, held: null } : s);
export const shownRelease = (s: ShownEdit): ShownEdit => (s.held ? { ...s, held: null } : s);
export const shownExpire = (s: ShownEdit, key: number): ShownEdit => (s.shown?.key === key ? { ...s, shown: null } : s);
