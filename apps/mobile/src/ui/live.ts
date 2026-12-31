import { useLayoutEffect, useState, useSyncExternalStore } from 'react';

/** A value a page keeps up to date for what it has open over itself: a sheet is drawn at the app's root, from what it was given as it opened. */
export interface Live<T> {
  get: () => T;
  subscribe: (heard: () => void) => () => void;
}

export function useLive<T>(value: T): Live<T> {
  const [live] = useState(() => {
    let now = value;
    const all = new Set<() => void>();
    return {
      get: () => now,
      subscribe: (heard: () => void) => {
        all.add(heard);
        return () => void all.delete(heard);
      },
      set: (next: T) => {
        if (Object.is(next, now)) return;
        now = next;
        for (const heard of all) heard();
      },
    };
  });
  useLayoutEffect(() => live.set(value), [live, value]);
  return live;
}

export const useLiveValue = <T>(live: Live<T>): T => useSyncExternalStore(live.subscribe, live.get);
