import { createStore, type StoreApi } from 'zustand';
import { z } from 'zod';
import { applyPlan, copyTemplate, templateFromPlan, templateSchema, uniqueTemplateName, workoutExerciseSchema, type Plan, type Template } from '@swole/shared';
import type { LocalDb } from '../../data/local';
import { getMeta, setMeta, storedVersion } from '../../data/pull';
import { enqueue } from '../../data/outbox';
import { createPlanActions, type PlanActions, type PrefLookup } from '../workout/planEdits';

/**
 * Workout templates on the phone (ADR 0023): the `templates` table, written locally first and
 * queued for sync like workouts. Deleting keeps the document (workouts still show the name).
 * The editor is a draft of one template, edited with the same plan actions as the active workout.
 */

export interface StoredTemplate {
  template: Template;
  deleted: boolean;
}

/** The template being edited. Kept on disk, so a killed app reopens the editor where it was. */
const templateDraftSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  note: z.string(),
  exercises: z.array(workoutExerciseSchema),
  createdAt: z.string(),
  /** Not saved yet: Save creates it. */
  isNew: z.boolean(),
  /**
   * The stored row's `updated_at` this draft was copied from (ADR 0030): a newer one means the
   * template changed elsewhere while it was open. Null for a new template.
   */
  baseVersion: z.string().nullable(),
});
export type TemplateDraft = z.infer<typeof templateDraftSchema>;

export type SaveResult = { ok: true; template: Template } | { ok: false; reason: 'no-name' | 'empty' | 'name-taken'; suggestion?: string };

export interface TemplateEditorState {
  draft: TemplateDraft | null;
  /** Changed since it was opened. */
  dirty: boolean;
}

export interface TemplateEditorActions extends PlanActions {
  /** Edit a saved template, or a new one (`template` null; `from` seeds it, e.g. a starter). */
  open: (id: string | null, from?: Pick<Template, 'name' | 'note' | 'exercises'>) => string;
  rename: (name: string) => void;
  setTemplateNote: (note: string) => void;
  save: () => SaveResult;
  discard: () => void;
  /**
   * Take the saved template again (ADR 0030: it changed elsewhere). `force` throws away unsaved
   * changes; without it a draft that holds changes (typing included) is left alone. Returns
   * whether it reloaded.
   */
  reload: (force?: boolean) => boolean;
  /** The editor screen went away: forget the draft unless it holds unsaved changes. */
  close: () => void;
}

export type TemplateEditorStore = StoreApi<TemplateEditorState> & { actions: TemplateEditorActions };

export interface TemplateStore {
  get: (id: string) => StoredTemplate | null;
  /** Templates not deleted, most recently changed first. */
  live: () => Template[];
  save: (t: Template) => Template;
  /** Deletes it (a tombstone; workouts keep the link) and closes it in the editor. */
  remove: (id: string) => void;
  /** Brings a deleted template back, renamed if its name was taken meanwhile. */
  restore: (id: string) => Template | null;
  /** A copy with fresh ids, named "Push 2". */
  duplicate: (id: string) => Template | null;
  /** A new template from a workout's plan (save as template). */
  fromPlan: (plan: Plan, name: string) => Template;
  /** Rewrites a template from a workout's plan (update template). */
  update: (id: string, plan: Plan) => Template | null;
  uniqueName: (name: string, own?: string) => string;
  editor: TemplateEditorStore;
}

const DRAFT_KEY = 'template_draft';
const draftOf = (t: Template, version: string | null): TemplateDraft => ({
  id: t.id,
  name: t.name,
  note: t.note,
  exercises: structuredClone(t.exercises),
  createdAt: t.createdAt,
  isNew: false,
  baseVersion: version,
});
const SAVE_DEBOUNCE_MS = 300;

/** A stored template. One this app can't read throws (ADR 0031): it is never left out quietly. */
const parse = (doc: string): Template => {
  return templateSchema.parse(JSON.parse(doc));
};

export function createTemplateStore(
  db: LocalDb,
  o: { uuid: () => string; kick: () => void; now?: () => string; /** Saved units and rest for an exercise added to a template. */ prefs?: PrefLookup },
): TemplateStore {
  const now = o.now ?? (() => new Date().toISOString());

  const get = (id: string): StoredTemplate | null => {
    const r = db.sql.getFirstSync<{ doc: string; deleted_at: string | null }>('SELECT doc, deleted_at FROM templates WHERE id = ?', id);
    return r ? { template: parse(r.doc), deleted: r.deleted_at != null } : null;
  };
  const live = () =>
    db.sql
      .getAllSync<{ doc: string }>('SELECT doc FROM templates WHERE deleted_at IS NULL ORDER BY updated_at DESC')
      .map((r) => parse(r.doc));
  const uniqueName = (name: string, own?: string) => uniqueTemplateName(name, live(), own);

  const save = (input: Template): Template => {
    const t = templateSchema.parse(input);
    db.write(() => {
      db.sql.runSync(
        `INSERT INTO templates (id, doc, updated_at, deleted_at) VALUES (?, ?, ?, NULL)
         ON CONFLICT (id) DO UPDATE SET doc = excluded.doc, updated_at = excluded.updated_at, deleted_at = NULL`,
        t.id,
        JSON.stringify(t),
        t.updatedAt,
      );
      enqueue(db, { entity: 'template', id: t.id, op: 'upsert', doc: t, updatedAt: t.updatedAt });
    });
    db.changed('templates', 'outbox');
    db.afterCommit(o.kick);
    return t;
  };

  const remove = (id: string) => {
    const cur = get(id);
    if (!cur || cur.deleted) return;
    const t = now();
    db.write(() => {
      db.sql.runSync('UPDATE templates SET deleted_at = ?, updated_at = ? WHERE id = ?', t, t, id);
      // The last document goes with the delete: a template the server never saw is kept as a tombstone.
      enqueue(db, { entity: 'template', id, op: 'delete', doc: cur.template, updatedAt: t });
    });
    db.changed('templates', 'outbox');
    db.afterCommit(o.kick);
  };

  const store: Omit<TemplateStore, 'editor'> = {
    get,
    live,
    save,
    remove,
    uniqueName,
    duplicate: (id) => {
      const cur = get(id);
      if (!cur) return null;
      return save(copyTemplate(cur.template, { id: o.uuid(), name: uniqueName(cur.template.name), now: now(), uuid: o.uuid }));
    },
    restore: (id) => {
      const cur = get(id);
      if (!cur || !cur.deleted) return cur?.template ?? null;
      return save({ ...cur.template, name: uniqueName(cur.template.name, id), updatedAt: now() });
    },
    fromPlan: (plan, name) => save(templateFromPlan(plan, { id: o.uuid(), name: uniqueName(name), now: now() })),
    update: (id, plan) => {
      const cur = get(id);
      if (!cur || cur.deleted) return null;
      return save(applyPlan(cur.template, plan, now()));
    },
  };
  const editor = createTemplateEditor(db, store, o.uuid, now, o.prefs);
  return {
    ...store,
    remove: (id) => {
      store.remove(id);
      if (editor.getState().draft?.id === id) editor.actions.discard();
    },
    editor,
  };
}

function createTemplateEditor(db: LocalDb, templates: Omit<TemplateStore, 'editor'>, uuid: () => string, now: () => string, prefs?: PrefLookup): TemplateEditorStore {
  // A saved draft must read as a draft, or this throws (ADR 0031); drafts kept by older apps are
  // brought up to this shape by a local migration (data/local.ts).
  const raw = getMeta(db, DRAFT_KEY);
  const restored = raw ? templateDraftSchema.parse(JSON.parse(raw)) : null;
  const store = createStore<TemplateEditorState>(() => ({ draft: restored, dirty: restored != null }));

  let timer: ReturnType<typeof setTimeout> | null = null;
  // Only unsaved changes are kept: a draft nobody changed would hide later updates to its template
  // (from a workout, or another device) the next time it is opened.
  const write = (d: TemplateDraft | null) => {
    if (d) setMeta(db, DRAFT_KEY, JSON.stringify(d));
    else db.sql.runSync('DELETE FROM meta WHERE key = ?', DRAFT_KEY);
  };
  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    const { draft, dirty } = store.getState();
    write(dirty ? draft : null);
  };
  store.subscribe(() => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(flush, SAVE_DEBOUNCE_MS);
  });

  const edit = (fn: (d: TemplateDraft) => TemplateDraft) => {
    const d = store.getState().draft;
    if (d) store.setState({ draft: fn(d), dirty: true });
  };
  const plan = createPlanActions<TemplateDraft>({ edit, uuid, prefs, onIdle: (run) => {
    const d = store.getState().draft;
    if (d) write(run(d));
  } });
  // A draft with no changes is only the template as it was when opened: drop it once the editor closes.
  const close = () => {
    if (store.getState().dirty) return;
    plan.commitTyped();
    if (!store.getState().dirty) store.setState({ draft: null });
  };

  const actions: TemplateEditorActions = {
    ...plan,
    open: (id, from) => {
      plan.commitTyped();
      const cur = store.getState().draft;
      // Coming back to unsaved changes (the app was closed, or the picker was on top): keep them.
      if (cur && id && cur.id === id && store.getState().dirty) {
        flush();
        return cur.id;
      }
      const saved = id ? templates.get(id) : null;
      const base = saved && !saved.deleted ? saved.template : null;
      const draft: TemplateDraft = base
        ? draftOf(base, storedVersion(db, 'template', base.id))
        : {
            id: uuid(),
            name: from ? templates.uniqueName(from.name) : '',
            note: from?.note ?? '',
            exercises: from ? structuredClone(from.exercises) : [],
            createdAt: now(),
            isNew: true,
            baseVersion: null,
          };
      store.setState({ draft, dirty: false });
      flush();
      return draft.id;
    },
    rename: (name) => {
      plan.commitTyped();
      edit((d) => ({ ...d, name: name.slice(0, 80) }));
    },
    setTemplateNote: (note) => {
      plan.commitTyped();
      edit((d) => ({ ...d, note: note.slice(0, 2000) }));
    },
    save: () => {
      plan.commitTyped();
      const d = store.getState().draft;
      if (!d) return { ok: false, reason: 'no-name' };
      const name = d.name.trim().replace(/\s+/g, ' ');
      if (!name) return { ok: false, reason: 'no-name' };
      if (d.exercises.length === 0) return { ok: false, reason: 'empty' };
      const suggestion = templates.uniqueName(name, d.id);
      if (suggestion.toLowerCase() !== name.toLowerCase()) return { ok: false, reason: 'name-taken', suggestion };
      const template = templates.save({
        id: d.id,
        name,
        note: d.note,
        createdAt: d.createdAt,
        updatedAt: now(),
        exercises: d.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, doneAt: null })) })),
      });
      store.setState({ draft: null, dirty: false });
      flush();
      return { ok: true, template };
    },
    close,
    reload: (force = false) => {
      plan.commitTyped();
      const { draft, dirty } = store.getState();
      if (!draft || draft.isNew || (dirty && !force)) return false;
      const saved = templates.get(draft.id);
      if (!saved || saved.deleted) return false;
      store.setState({ draft: draftOf(saved.template, storedVersion(db, 'template', draft.id)), dirty: false });
      flush();
      return true;
    },
    discard: () => {
      plan.commitTyped();
      store.setState({ draft: null, dirty: false });
      flush();
    },
  };
  return Object.assign(store, { actions });
}
