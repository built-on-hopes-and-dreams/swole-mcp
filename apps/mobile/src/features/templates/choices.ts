import type { TemplateRow } from './hooks';
import { starters, type Starter } from './starters';

/**
 * What the user can start a plan from (ADR 0023, ADR 0059): their saved templates, or, while they
 * have none, the starter plans. Starters are not stored and are not templates: opening one makes
 * the user's own copy in the editor. Every screen that offers templates (Start workout, the Library
 * shelf, Library > Templates, the Routines shelf's "save a template first") reads this one value, so
 * no screen says "no templates" while another shows plans as if they were saved.
 */
export type TemplateChoices = { saved: true; rows: readonly TemplateRow[] } | { saved: false; starters: readonly Starter[] };

export function templateChoices(rows: readonly TemplateRow[]): TemplateChoices {
  return rows.length ? { saved: true, rows } : { saved: false, starters: starters() };
}
