import { useEffect, useState } from 'react';
import type { CustomExerciseSuggestion } from './assistant';
import type { ExerciseFill } from './AssistantSearch';
import { NO_FILL, fillFields, undoFill, type FormFill, type FormValues } from './formFill';

/**
 * The assistant's answer going into a form as it streams in (ADR 0027): each field goes in as it
 * arrives, except the ones the user set (`touch`); Undo puts back what the assistant changed.
 * A failed answer takes back what of it streamed in; a new name's answer replaces the earlier
 * name's fields; after Undo, the name those fields came from isn't filled again (a new name is).
 */
export function useFormFill<V extends FormValues>(opts: {
  fill: ExerciseFill | null;
  /** False for a form that edits an existing exercise: nothing is filled. */
  enabled: boolean;
  /** The form as it is this render. */
  read: () => V;
  write: (v: V) => void;
  fieldsOf: (f: Partial<CustomExerciseSuggestion>) => Partial<V>;
}): { touch: (k: keyof V) => void; undo: () => void; filledAny: boolean; applied: Partial<V> } {
  const { fill, enabled, read, write, fieldsOf } = opts;
  const [touched, setTouched] = useState<ReadonlySet<keyof V>>(new Set());
  const [filled, setFilled] = useState<FormFill<V>>(NO_FILL as FormFill<V>);
  // Names lowercased: the one the fields in `filled` came from, and the one last undone.
  const [filledFor, setFilledFor] = useState<string | null>(null);
  const [undoneFor, setUndoneFor] = useState<string | null>(null);

  useEffect(() => {
    const forName = fill?.name.toLowerCase();
    if (!fill || !enabled || undoneFor === forName) return;
    const fresh = filledFor === forName;
    if (fill.failed) {
      // Design: an answer that fails its check is ignored and the screen stays as it was, so what
      // of this answer streamed in comes back out (fields the user changed since stay). An
      // earlier name's fields aren't this answer's: they stay until a good answer replaces them.
      if (fresh) {
        write(undoFill(read(), filled));
        setFilled(NO_FILL as FormFill<V>);
        setFilledFor(null);
      }
      return;
    }
    const start = fresh ? read() : undoFill(read(), filled);
    const r = fillFields(start, touched, fieldsOf(fill.fields), fresh ? filled : (NO_FILL as FormFill<V>));
    write(r.form);
    setFilled(r.fill);
    setFilledFor(forName ?? null);
    // Runs on each new part of the answer; the form values it reads are this render's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fill]);

  return {
    touch: (k) => setTouched((t) => (t.has(k) ? t : new Set([...t, k]))),
    undo: () => {
      write(undoFill(read(), filled));
      setFilled(NO_FILL as FormFill<V>);
      // Undo is for the name these fields came from (maybe an earlier one), so a new name still fills.
      setUndoneFor(filledFor);
      setFilledFor(null);
    },
    filledAny: Object.keys(filled.applied).length > 0,
    applied: filled.applied,
  };
}
