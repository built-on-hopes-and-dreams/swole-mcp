import { useStore } from 'zustand';
import { templateSchema, workoutSchema, type Template, type Workout } from '@swole/shared';
import { useLocal } from '../../data/db';
import { useUserScope } from '../../user/UserScope';
import type { TemplateEditorActions, TemplateEditorState } from './templates';

export interface TemplateRow {
  template: Template;
  /** When a workout from it last started; null = never used. */
  lastUsed: string | null;
  uses: number;
}

// Stored rows were checked when they were pulled or saved; one that doesn't read now throws (ADR 0031).
const parseTemplate = (doc: string): Template => templateSchema.parse(JSON.parse(doc));
const parseWorkout = (doc: string): Workout => workoutSchema.parse(JSON.parse(doc));

/** The user's templates, the last used first, then the newest. Local db: instant. */
export function useTemplates(): TemplateRow[] {
  const { db } = useUserScope();
  return useLocal(db, ['templates', 'workouts'], (sql) =>
    sql
      .getAllSync<{ doc: string; last_used: string | null; uses: number }>(
        `SELECT t.doc, u.last_used, COALESCE(u.uses, 0) AS uses
         FROM templates t
         LEFT JOIN (
           SELECT json_extract(doc, '$.templateId') AS template_id, MAX(started_at) AS last_used, COUNT(*) AS uses
           FROM workouts WHERE deleted_at IS NULL GROUP BY template_id
         ) u ON u.template_id = t.id
         WHERE t.deleted_at IS NULL
         ORDER BY u.last_used IS NULL, u.last_used DESC, t.updated_at DESC`,
      )
      .map((r) => ({ template: parseTemplate(r.doc), lastUsed: r.last_used, uses: r.uses })),
  );
}

/** One template, deleted ones included (a workout's link still names it). */
export function useTemplate(id: string | null | undefined): { template: Template; deleted: boolean } | null {
  const { db } = useUserScope();
  return useLocal(
    db,
    ['templates'],
    (sql) => {
      if (!id) return null;
      const r = sql.getFirstSync<{ doc: string; deleted_at: string | null }>('SELECT doc, deleted_at FROM templates WHERE id = ?', id);
      const template = r ? parseTemplate(r.doc) : null;
      return template ? { template, deleted: r!.deleted_at != null } : null;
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
  const { db } = useUserScope();
  return useLocal(
    db,
    ['workouts'],
    (sql) => {
      if (!templateId || !before) return null;
      const r = sql.getFirstSync<{ doc: string }>(
        `SELECT doc FROM workouts WHERE deleted_at IS NULL AND ended_at IS NOT NULL AND json_extract(doc, '$.templateId') = ? AND started_at < ? ORDER BY started_at DESC LIMIT 1`,
        templateId,
        before,
      );
      return r ? parseWorkout(r.doc) : null;
    },
    [templateId, before],
  );
}

/** Finished workouts done from a template, newest first. */
export function useTemplateWorkouts(templateId: string, limit = 10): Workout[] {
  const { db } = useUserScope();
  return useLocal(
    db,
    ['workouts'],
    (sql) =>
      sql
        .getAllSync<{ doc: string }>(
          `SELECT doc FROM workouts WHERE deleted_at IS NULL AND json_extract(doc, '$.templateId') = ? ORDER BY started_at DESC LIMIT ?`,
          templateId,
          limit,
        )
        .map((r) => parseWorkout(r.doc)),
    [templateId, limit],
  );
}

export function useTemplateEditor<T>(select: (s: TemplateEditorState) => T): T {
  return useStore(useUserScope().templates.editor, select);
}
export const useTemplateEditorActions = (): TemplateEditorActions => useUserScope().templates.editor.actions;
