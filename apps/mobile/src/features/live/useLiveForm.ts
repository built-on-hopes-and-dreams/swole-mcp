/**
 * A small live editor for one saved row (a weigh-in, a body-fat reading, a night of sleep): the form
 * starts from the row, knows when it holds changes, and follows the row when it changes elsewhere
 * (ADR 0030: a clean form reloads by itself, a dirty one asks through `ChangedElsewhere`), with the
 * agent's live mark on the open form. For a new row (`version` null) it is a plain form.
 */
import { useState } from 'react';
import { useLiveDraft } from '../../data/hooks';
import { useLiveMarkView } from '../../data/useMarks';
import { useUserScope } from '../../user/UserScope';

export function useLiveForm<F>(o: { root: string; id: string | null; version: string | null; seed: () => F }) {
  const { engine, marks } = useUserScope();
  const [base, setBase] = useState(() => ({ form: o.seed(), version: o.version }));
  const [form, setForm] = useState(base.form);
  const dirty = JSON.stringify(form) !== JSON.stringify(base.form);
  const reload = () => {
    const next = { form: o.seed(), version: o.version };
    setBase(next);
    setForm(next.form);
  };
  const live = useLiveDraft(engine, { root: o.root, key: o.id ? { id: o.id } : null, base: base.version, dirty, reload });
  const agent = useLiveMarkView(marks, o.root, o.id, dirty);
  const set = <K extends keyof F>(k: K, v: F[K]) => setForm((f) => ({ ...f, [k]: v }));
  return { form, base: base.form, version: base.version, dirty, set, reload, live, agent };
}
