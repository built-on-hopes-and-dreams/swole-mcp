/**
 * A live editor (ADR 0030): the form starts from what is stored, knows when it holds changes, and follows the row when
 * it changes elsewhere (a clean form reloads by itself, a changed one asks, `Elsewhere` in LiveForm), with the agent's
 * live mark on the open form. For a new row (`version` null) it is a plain form. Every editor of a saved thing uses it.
 */
import { useState } from 'react';
import { useLiveDraft } from '../../data/hooks';
import { useLiveMarkView } from '../../data/useMarks';
import { useUserScope } from '../../user/UserScope';

export interface Read<F, B> {
  form: F;
  /** The stored row's version; null for one not saved yet. */
  version: string | null;
  /** The stored thing itself, for what Save compares with. */
  base?: B;
}

export function useLiveForm<F, B = undefined>(o: {
  root: string;
  id: string | null;
  /** Its key where that is not `{ id }`. */
  key?: Record<string, string>;
  /** What it is called in "changed elsewhere". */
  what: string;
  /** The form as stored now. */
  read: () => Read<F, B>;
  /** What of the form counts as a change, where not all of it does (a list's own row keys don't). */
  counts?: (form: F) => unknown;
}) {
  const { engine, marks } = useUserScope();
  const counts = o.counts ?? ((f: F) => f);
  const [seed, setSeed] = useState(o.read);
  const [form, setForm] = useState(seed.form);
  const dirty = JSON.stringify(counts(form)) !== JSON.stringify(counts(seed.form));
  const reload = () => {
    const next = o.read();
    setSeed(next);
    setForm(next.form);
  };
  const live = useLiveDraft(engine, { root: o.root, key: o.id && seed.version ? (o.key ?? { id: o.id }) : null, base: seed.version, dirty, reload });
  const agent = useLiveMarkView(marks, o.root, o.id, dirty);
  const set = <K extends keyof F>(k: K, v: F[K]) => setForm((f) => ({ ...f, [k]: v }));
  const put = (patch: Partial<F>) => setForm((f) => ({ ...f, ...patch }));
  return {
    what: o.what, form, dirty, live, agent, reload, set, put, setForm,
    /** What the form was filled from. */
    base: seed.form,
    version: seed.version,
    stored: seed.base as B,
    /** Its own save: what is stored now is no change made elsewhere. */
    saved: setSeed,
  };
}

/** What the parts around a form need of it (LiveForm.tsx), whatever it holds. */
export type LiveFormState = Pick<ReturnType<typeof useLiveForm<unknown, unknown>>, 'what' | 'dirty' | 'live' | 'agent' | 'reload'>;
