import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { NO_MARK, NO_SHOWN_EDIT, TAG_MS, shownExpire, shownOnEdit, shownRelease, shownReplay, type LiveAdding, type LiveEdit, type LiveMarkView, type LiveMarks } from './marks';

/** What an agent is doing to one root right now (marks.ts). `id` as docId names it. */
export function useLiveMark(marks: LiveMarks, root: string, id: string | null | undefined): LiveMarkView {
  const subscribe = useCallback((fn: () => void) => (id ? marks.subscribe(root, id, fn) : () => {}), [marks, root, id]);
  return useSyncExternalStore(subscribe, () => (id ? marks.get(root, id) : NO_MARK));
}

/**
 * What one screen shows of it: who is editing, and the change to light up for TAG_MS. `hold`
 * (unsaved changes on screen) keeps a change back; `replay` shows it ("Load it"). When the hold
 * ends by itself, the change kept back is dropped (`afterHold` 'drop': the user kept their own) or
 * shown ('show': the screen was waiting to draw the new version).
 */
export function useLiveMarkView(
  marks: LiveMarks,
  root: string,
  id: string | null | undefined,
  hold = false,
  afterHold: 'drop' | 'show' = 'drop',
): { editing: string | null; shown: LiveEdit | null; held: LiveEdit | null; latestBy: string | null; replay: () => void } {
  const now = useLiveMark(marks, root, id);
  const [s, setS] = useState(NO_SHOWN_EDIT);
  useEffect(() => setS((x) => shownOnEdit(x, now.edit, hold)), [now.edit]); // eslint-disable-line react-hooks/exhaustive-deps
  // The hold ended: changes on screen saved or kept as theirs ('drop'), or the new version drawn ('show').
  useEffect(() => {
    if (!hold) setS(afterHold === 'show' ? shownReplay : shownRelease);
  }, [hold]); // eslint-disable-line react-hooks/exhaustive-deps
  const key = s.shown?.key;
  useEffect(() => {
    if (key === undefined) return;
    const t = setTimeout(() => setS((x) => shownExpire(x, key)), TAG_MS);
    return () => clearTimeout(t);
  }, [key]);
  return { editing: now.editing, shown: s.shown, held: s.held, latestBy: now.latestBy, replay: useCallback(() => setS(shownReplay), []) };
}

/** The roots of one table an agent is creating now, for a list to show where they will appear. */
export function useLiveAdding(marks: LiveMarks, root: string): readonly LiveAdding[] {
  const subscribe = useCallback((fn: () => void) => marks.subscribeAdding(root, fn), [marks, root]);
  return useSyncExternalStore(subscribe, () => marks.adding(root));
}

/**
 * Whether the latest change was stored after the server read on screen came back (`drawnAt`), for a
 * view drawn from the server: the change waits until a newer read is drawn. `drawnAt` undefined:
 * the view is drawn from the phone's own copy, nothing to wait for.
 */
export const arrivedAfterRead = (edit: LiveEdit | null, drawnAt: number | undefined): boolean => drawnAt !== undefined && edit !== null && edit.at > drawnAt;

/**
 * useLiveMarkView for a view drawn from a server read (`drawnAt`: when the read on screen came back,
 * 0 while one runs). A change stored after that read waits until a newer read is drawn, even once
 * the marks have let it go; if that takes longer than its tag would have stayed, it is dropped, so it
 * never lights old content late.
 */
export function useServerDrawnMarkView(marks: LiveMarks, root: string, id: string | null | undefined, drawnAt: number) {
  const current = useLiveMark(marks, root, id).edit;
  const held = useRef<LiveEdit | null>(null);
  const wait = arrivedAfterRead(current, drawnAt) || arrivedAfterRead(held.current, drawnAt);
  const fresh = held.current !== null && Date.now() - held.current.at < TAG_MS;
  const view = useLiveMarkView(marks, root, id, wait, fresh ? 'show' : 'drop');
  held.current = view.held;
  return view;
}

/**
 * What an agent is doing to any of several documents shown as one thing (a day's food on the
 * Lifestyle card): who is editing one now, and the newest change among them, for TAG_MS. Pass `ids`
 * as a stable joined key's parts; the view re-subscribes when the set changes.
 */
export function useLiveMarksOf(marks: LiveMarks, root: string, ids: readonly string[]): { editing: string | null; shown: LiveEdit | null } {
  const key = ids.join('|');
  const subscribe = useCallback(
    (fn: () => void) => {
      const stops = ids.map((id) => marks.subscribe(root, id, fn));
      return () => stops.forEach((s) => s());
    },
    [marks, root, key], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const snapshot = useRef<{ editing: string | null; edit: LiveEdit | null }>({ editing: null, edit: null });
  const read = () => {
    let editing: string | null = null;
    let edit: LiveEdit | null = null;
    for (const id of ids) {
      const v = marks.get(root, id);
      editing ??= v.editing;
      if (v.edit && (!edit || v.edit.at > edit.at)) edit = v.edit;
    }
    const s = snapshot.current;
    if (s.editing !== editing || s.edit !== edit) snapshot.current = { editing, edit };
    return snapshot.current;
  };
  const now = useSyncExternalStore(subscribe, read);
  const [s, setS] = useState(NO_SHOWN_EDIT);
  useEffect(() => setS((x) => shownOnEdit(x, now.edit, false)), [now.edit]);
  const shownKey = s.shown?.key;
  useEffect(() => {
    if (shownKey === undefined) return;
    const t = setTimeout(() => setS((x) => shownExpire(x, shownKey)), TAG_MS);
    return () => clearTimeout(t);
  }, [shownKey]);
  return { editing: now.editing, shown: s.shown };
}
