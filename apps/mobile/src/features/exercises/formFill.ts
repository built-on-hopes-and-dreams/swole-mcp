/**
 * The assistant filling a form (ADR 0027, design "fields filling in as they come"): each field it
 * answers goes into the form as it arrives, unless the user has set that field themselves. Undo
 * puts back only the fields still as the assistant left them, so the user's later edits stay.
 */

export type FormValues = Record<string, unknown>;

/** Same value for a form field (lists compared in order). */
export function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export interface FormFill<V extends FormValues> {
  /** The form as it was before the first field was filled: what Undo goes back to. */
  before: Partial<V>;
  /** What the assistant put in each field it filled. */
  applied: Partial<V>;
}

export const NO_FILL = { before: {}, applied: {} };

/**
 * Puts `fields` into `form`, except the ones in `touched` (set by the user). Returns the new form
 * and the fill record; a field already holding that value changes nothing.
 */
export function fillFields<V extends FormValues>(form: V, touched: ReadonlySet<keyof V>, fields: Partial<V>, fill: FormFill<V>): { form: V; fill: FormFill<V> } {
  const next = { ...form };
  const before = { ...fill.before };
  const applied = { ...fill.applied };
  for (const key of Object.keys(fields) as (keyof V)[]) {
    if (touched.has(key)) continue;
    const value = fields[key] as V[keyof V];
    if (!(key in before)) before[key] = form[key];
    applied[key] = value;
    next[key] = value;
  }
  return { form: next, fill: { before, applied } };
}

/** Undo: the fields still holding what the assistant put there go back to what they were. */
export function undoFill<V extends FormValues>(form: V, fill: FormFill<V>): V {
  const next = { ...form };
  for (const key of Object.keys(fill.applied) as (keyof V)[]) {
    if (sameValue(form[key], fill.applied[key])) next[key] = fill.before[key] as V[keyof V];
  }
  return next;
}
