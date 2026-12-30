import { useMemo } from 'react';
import { useStore } from 'zustand';
import { compareInstants, type Template, type Workout } from '@swole/shared';
import { useLocal } from '../../data/hooks';
import { useUserScope } from '../../user/UserScope';
import { WORKOUT_TABLES, finishedRev, finishedWorkouts } from '../workout/read';
import { useFinishedLocal } from '../workout/history';
import { templateChoices, type TemplateChoices } from './choices';
import { TEMPLATE_TABLES, type TemplateEditorActions, type TemplateEditorState } from './templates';

export interface TemplateRow {
  template: Template;
  /** When a workout from it last started; null = never used. */
  lastUsed: string | null;
  uses: number;
}

/** Every template's name by its id, for the plans that name them. */
export function useTemplateNames(): ReadonlyMap<string, string> {
  const templates = useTemplates();
  return useMemo(() => new Map(templates.map((r) => [r.template.id, r.template.name])), [templates]);
}

/** The user's templates, the last used first, then the newest. Local: instant, and live (an agent's change shows at once). */
export function useTemplates(): TemplateRow[] {
  const { engine } = useUserScope();
  return useLocal(
    engine,
    [...TEMPLATE_TABLES, ...WORKOUT_TABLES],
    () => {
      const used = new Map(
        engine.sql
          .getAllSync<{ template_id: string; last_used: string; uses: number }>(
            'SELECT template_id, MAX(started_at) AS last_used, COUNT(*) AS uses FROM workouts WHERE ended_at IS NOT NULL AND template_id IS NOT NULL GROUP BY template_id',
          )
          .map((r) => [r.template_id, r]),
      );
      return engine
        .aggregates('template', { archived_at: null }, [['updated_at', 'desc']])
        .map(({ value }) => ({ template: value, lastUsed: used.get(value.id)?.last_used ?? null, uses: used.get(value.id)?.uses ?? 0 }))
        .sort((a, b) => (a.lastUsed == null ? 1 : 0) - (b.lastUsed == null ? 1 : 0) || (a.lastUsed && b.lastUsed ? compareInstants(b.lastUsed, a.lastUsed) : 0));
    },
    [],
    () => `${engine.version(TEMPLATE_TABLES)}|${finishedRev(engine)}`,
  );
}

/** What the user can start a plan from: their templates, else the starters (choices.ts). The one read every screen that offers templates uses. */
export function useTemplateChoices(): TemplateChoices {
  const rows = useTemplates();
  return useMemo(() => templateChoices(rows), [rows]);
}

/** One template, deleted ones included (a workout's link still names it). */
export function useTemplate(id: string | null | undefined): { template: Template; deleted: boolean; version: string } | null {
  const { engine } = useUserScope();
  return useLocal(
    engine,
    TEMPLATE_TABLES,
    () => {
      const e = id ? engine.aggregate('template', { id }) : null;
      return e ? { template: e.value, deleted: e.root.archived_at != null, version: String(e.root.version) } : null;
    },
    [id],
  );
}

/**
 * The last finished workout of the same template that started before `w` (a recap's comparison,
 * ADR 0040), or null. No workout, or one with no template: nothing is read.
 */
export function usePreviousTemplateWorkout(w: Pick<Workout, 'templateId' | 'startedAt'> | null): Workout | null {
  const templateId = w?.templateId ?? null;
  const before = w?.startedAt ?? null;
  const { engine } = useUserScope();
  return useFinishedLocal(() => (templateId && before ? (finishedWorkouts(engine, { template_id: templateId, started_at: { lt: new Date(Date.parse(before)).toISOString() } }, 1)[0] ?? null) : null), [templateId, before]);
}

/** Finished workouts done from a template, newest first. */
export function useTemplateWorkouts(templateId: string, limit = 10): Workout[] {
  const { engine } = useUserScope();
  return useFinishedLocal(() => finishedWorkouts(engine, { template_id: templateId }, limit), [templateId, limit]);
}

export function useTemplateEditor<T>(select: (s: TemplateEditorState) => T): T {
  return useStore(useUserScope().templates.editor, select);
}
export const useTemplateEditorActions = (): TemplateEditorActions => useUserScope().templates.editor.actions;
