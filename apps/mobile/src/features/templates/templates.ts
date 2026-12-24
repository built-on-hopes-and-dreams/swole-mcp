import { z } from 'zod';
import { createStore, type StoreApi } from 'zustand';
import { aggregateTables, templateEdits, uniqueTemplateName, workoutExerciseSchema, type Plan, type Template, type TemplateDraftContent, type WorkoutExercise } from '@swole/shared';
import type { Engine, GroupCommand } from '../../data/engine';
import { createPlanActions, type PlanActions, type PrefLookup } from '../workout/planEdits';

/**
 * Workout templates on the phone (ADR 0023): read from their rows, every change a command (ADR 0048).
 * Deleting archives (workouts still show the name). The editor is a draft of one template, edited
 * with the same plan actions as the running workout; Save sends only what changed since it was opened
 * (`templateEdits`: rename, add, move, set values…), as one group, so an agent's edit to another part
 * of the template meanwhile stays.
 */

export const TEMPLATE_TABLES = aggregateTables('template');

export interface StoredTemplate {
  template: Template;
  deleted: boolean;
  /** Its stored version (a change number), for "changed elsewhere". */
  version: string;
}

/** The template being edited. Kept on the phone (engine drafts), so a killed app reopens the editor where it was. */
export interface TemplateDraft {
  id: string;
  name: string;
  note: string;
  exercises: WorkoutExercise[];
  createdAt: string;
  /** Not saved yet: Save creates it. */
  isNew: boolean;
  /** The stored version this draft was copied from (ADR 0030): a newer one means it changed elsewhere. Null for a new template. */
  baseVersion: string | null;
  /** The template as it was opened: Save sends the difference from it. Null for a new template. */
  base: TemplateDraftContent | null;
}

export type SaveResult = { ok: true; template: Template } | { ok: false; reason: 'no-name' | 'empty' | 'name-taken' | 'failed'; suggestion?: string };

export interface TemplateEditorState {
  draft: TemplateDraft | null;
  /** Changed since it was opened. */
  dirty: boolean;
}

export interface TemplateEditorActions extends PlanActions {
  /** Edit a saved template, or a new one (`id` null; `from` seeds it, e.g. a starter). */
  open: (id: string | null, from?: Pick<Template, 'name' | 'note' | 'exercises'>) => string;
  rename: (name: string) => void;
  setTemplateNote: (note: string) => void;
  save: () => Promise<SaveResult>;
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

export type TemplateEditorStore = StoreApi<TemplateEditorState> & {
  actions: TemplateEditorActions;
  /** Writes what was typed and the unsaved draft now; the save timer stops. */
  dispose: () => void;
};

export interface TemplateStore {
  /** The user's scope ended: the editor's typing and unsaved draft are written now, and its timer stops. */
  dispose: () => void;
  get: (id: string) => StoredTemplate | null;
  /** Templates not deleted, most recently changed first. */
  live: () => Template[];
  /** Deletes it (archived; workouts keep the link) and closes it in the editor. */
  remove: (id: string) => void;
  /** The routines that still plan it, by name: what deleting it would leave unstartable (a dry run of the delete, offline too). */
  usedBy: (id: string) => Promise<string[]>;
  /** Brings a deleted template back, renamed if its name was taken meanwhile. */
  restore: (id: string) => void;
  /** A copy with fresh ids, named "Push 2". Resolves with its id. */
  duplicate: (id: string) => Promise<string | null>;
  /**
   * A new template from a plan (a friend's workout copied), after the commands it needs first (the
   * friend's own exercises adopted), all as one group and one local transaction: a refusal leaves
   * nothing, so trying again makes no second copy. Resolves with its id.
   */
  fromPlan: (plan: Plan, name: string, first?: readonly GroupCommand[]) => Promise<string>;
  /** A new template from a workout's plan (save as template); `link`: the workout then counts as started from it. */
  saveFromWorkout: (workoutId: string, plan: Plan, name: string, link: boolean) => Promise<{ id: string; name: string; links: PlanLinkIds }>;
  /** Rewrites the workout's template from its plan (update template); the workout is linked to the new version. */
  updateFromWorkout: (workoutId: string, plan: Plan) => Promise<PlanLinkIds>;
  uniqueName: (name: string, own?: string) => string;
  editor: TemplateEditorStore;
}

/** Which template row each of a plan's exercises and sets became (by the plan's own ids). */
export type PlanLinkIds = { exercises: Record<string, string>; sets: Record<string, string> };

const DRAFT = { kind: 'template', id: 'editor' } as const;
const contentOf = (t: Pick<Template, 'name' | 'note' | 'exercises'>): TemplateDraftContent => ({ name: t.name, note: t.note, exercises: structuredClone(t.exercises) });
const draftOf = (t: Template, version: string): TemplateDraft => ({
  id: t.id,
  name: t.name,
  note: t.note,
  exercises: structuredClone(t.exercises),
  createdAt: t.createdAt,
  isNew: false,
  baseVersion: version,
  base: contentOf(t),
});
const SAVE_DEBOUNCE_MS = 300;
const warn = (what: string) => (e: unknown) => console.warn(`[templates] ${what} failed:`, e);

export function createTemplateStore(engine: Engine, o: { now?: () => string; /** Saved units and rest for an exercise added to a template. */ prefs?: PrefLookup } = {}): TemplateStore {
  const now = o.now ?? (() => new Date().toISOString());

  const get = (id: string): StoredTemplate | null => {
    const e = engine.aggregate('template', { id });
    return e ? { template: e.value, deleted: e.root.archived_at != null, version: String(e.root.version) } : null;
  };
  const live = () => engine.aggregates('template', { archived_at: null }, [['updated_at', 'desc']]).map((x) => x.value);
  const uniqueName = (name: string, own?: string) =>
    uniqueTemplateName(
      name,
      engine.read('templates', { archived_at: null }).map((t) => ({ id: String(t.id), name: String(t.name) })),
      own,
    );

  const store: Omit<TemplateStore, 'editor' | 'dispose'> = {
    get,
    live,
    uniqueName,
    remove: (id) => void engine.run('delete_template', { templateId: id }).catch(warn('delete')),
    usedBy: async (id) =>
      (await engine.run('delete_template', { templateId: id }, { dryRun: true })).notices.filter((n) => n.code === 'used_by_routine').map((n) => String(n.detail?.routineName)),
    restore: (id) => void engine.run('restore_template', { templateId: id }).catch(warn('restore')),
    duplicate: async (id) => (await engine.run<{ template: { id: string } }>('copy_template', { templateId: id })).output.template.id,
    fromPlan: async (plan, name, first = []) => {
      const [create] = templateEdits('', null, { name, note: '', exercises: plan.exercises });
      const results = await engine.runAll([...first, { name: create!.command, input: create!.input }], { groupId: engine.uuid() });
      return (results.at(-1)!.output as { template: { id: string } }).template.id;
    },
    saveFromWorkout: async (workoutId, plan, name, link) => {
      const r = await engine.run<{ templateId: string; name: string; links: PlanLinkIds }>('save_workout_as_template', { workoutId, name, plan: plan.exercises, link });
      return { id: r.output.templateId, name: r.output.name, links: r.output.links };
    },
    updateFromWorkout: async (workoutId, plan) => (await engine.run<{ links: PlanLinkIds }>('update_template_from_workout', { workoutId, plan: plan.exercises })).output.links,
  };
  const editor = createTemplateEditor(engine, store, now, o.prefs);
  return {
    ...store,
    dispose: editor.dispose,
    remove: (id) => {
      store.remove(id);
      if (editor.getState().draft?.id === id) editor.actions.discard();
    },
    editor,
  };
}

function createTemplateEditor(engine: Engine, templates: Omit<TemplateStore, 'editor' | 'dispose'>, now: () => string, prefs?: PrefLookup): TemplateEditorStore {
  // Kept by the version of the app that wrote it: read as today's shape, or not at all.
  const kept = engine.drafts.get<TemplateDraft>(DRAFT.kind, DRAFT.id);
  const rows = kept && z.object({ exercises: z.array(workoutExerciseSchema), base: z.object({ exercises: z.array(workoutExerciseSchema) }).nullable() }).safeParse(kept);
  const restored = kept && rows?.success ? { ...kept, exercises: rows.data.exercises, base: kept.base && { ...kept.base, exercises: rows.data.base!.exercises } } : null;
  const store = createStore<TemplateEditorState>(() => ({ draft: restored, dirty: restored != null }));

  let timer: ReturnType<typeof setTimeout> | null = null;
  // Only unsaved changes are kept: a draft nobody changed would hide later updates to its template
  // (from a workout, an agent, another device) the next time it is opened.
  const write = (d: TemplateDraft | null) => {
    if (d) engine.drafts.put(DRAFT.kind, DRAFT.id, d);
    else engine.drafts.remove(DRAFT.kind, DRAFT.id);
  };
  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    const { draft, dirty } = store.getState();
    write(dirty ? draft : null);
  };
  const unsubscribe = store.subscribe(() => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(flush, SAVE_DEBOUNCE_MS);
  });

  const edit = (fn: (d: TemplateDraft) => TemplateDraft) => {
    const d = store.getState().draft;
    if (d) store.setState({ draft: fn(d), dirty: true });
  };
  const plan = createPlanActions<TemplateDraft>({
    edit,
    uuid: () => engine.uuid(),
    prefs,
    onIdle: (run) => {
      const d = store.getState().draft;
      if (d) write(run(d));
    },
  });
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
      const draft: TemplateDraft =
        saved && !saved.deleted
          ? draftOf(saved.template, saved.version)
          : {
              id: engine.uuid(),
              name: from ? templates.uniqueName(from.name) : '',
              note: from?.note ?? '',
              exercises: from ? structuredClone(from.exercises) : [],
              createdAt: now(),
              isNew: true,
              baseVersion: null,
              base: null,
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
    save: async () => {
      plan.commitTyped();
      const d = store.getState().draft;
      if (!d) return { ok: false, reason: 'no-name' };
      const name = d.name.trim().replace(/\s+/g, ' ');
      if (!name) return { ok: false, reason: 'no-name' };
      if (d.exercises.length === 0) return { ok: false, reason: 'empty' };
      const suggestion = templates.uniqueName(name, d.isNew ? undefined : d.id);
      if (suggestion.toLowerCase() !== name.toLowerCase()) return { ok: false, reason: 'name-taken', suggestion };
      const content: TemplateDraftContent = { name, note: d.note, exercises: d.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, doneAt: null })) })) };
      const groupId = engine.uuid();
      let id = d.isNew ? null : d.id;
      try {
        // Deleted elsewhere while open and kept here: Save brings it back under the same id.
        const restore = !d.isNew && templates.get(d.id)?.deleted === true;
        // One transaction on the phone: a refused part leaves nothing applied, so the draft and its base stay as they were.
        const edits = templateEdits(d.id, d.isNew ? null : d.base, content, { restore }).map((e) => ({ name: e.command, input: e.input }));
        for (const r of await engine.runAll(edits, { groupId })) id ??= (r.output as { template?: { id: string } }).template?.id ?? null;
      } catch (e) {
        warn('save')(e);
        return { ok: false, reason: 'failed' };
      }
      const template = id ? templates.get(id)?.template : null;
      if (!template) return { ok: false, reason: 'failed' };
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
      store.setState({ draft: draftOf(saved.template, saved.version), dirty: false });
      flush();
      return true;
    },
    discard: () => {
      plan.commitTyped();
      store.setState({ draft: null, dirty: false });
      flush();
    },
  };
  return Object.assign(store, {
    actions,
    dispose: () => {
      plan.commitTyped();
      unsubscribe();
      flush();
    },
  });
}
