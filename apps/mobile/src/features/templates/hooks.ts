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

const parseTemplate = (doc: string): Template | null => {
  const r = templateSchema.safeParse(JSON.parse(doc));
  return r.success ? r.data : null;
};
const parseWorkout = (doc: string): Workout | null => {
  const r = workoutSchema.safeParse(JSON.parse(doc));
  return r.success ? r.data : null;
};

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
      .flatMap((r) => {
        const template = parseTemplate(r.doc);
        return template ? [{ template, lastUsed: r.last_used, uses: r.uses }] : [];
      }),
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
        .map((r) => parseWorkout(r.doc))
        .filter((w): w is Workout => w !== null),
    [templateId, limit],
  );
}

export function useTemplateEditor<T>(select: (s: TemplateEditorState) => T): T {
  return useStore(useUserScope().templates.editor, select);
}
export const useTemplateEditorActions = (): TemplateEditorActions => useUserScope().templates.editor.actions;
