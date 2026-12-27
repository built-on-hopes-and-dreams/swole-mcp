import { useLayoutEffect, useState, useSyncExternalStore } from 'react';

/** The backdrops showing now, the lowest first: a drawer, a sheet over it, a list open over that. */
let showing: readonly symbol[] = [];
const listeners = new Set<() => void>();
const set = (next: readonly symbol[]) => {
  showing = next;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** Whether this backdrop lies over another one. `live` false: it is up, but its screen is covered by another. */
export function useOverAnother(live: boolean): boolean {
  const [id] = useState(() => Symbol('backdrop'));
  useLayoutEffect(() => {
    if (!live) return;
    set([...showing, id]);
    return () => set(showing.filter((x) => x !== id));
  }, [id, live]);
  return useSyncExternalStore(subscribe, () => showing.indexOf(id) > 0);
}

/** Whether a sheet, a menu or a drawer is open now, for what isn't drawn. */
export const pageCovered = () => showing.length > 0;

/** Whether any backdrop covers the page now: what lies under it is blurred and dimmed, so it can hold its animations still. */
export function usePageCovered(): boolean {
  return useSyncExternalStore(subscribe, pageCovered);
}
