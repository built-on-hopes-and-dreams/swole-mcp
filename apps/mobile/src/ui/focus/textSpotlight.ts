import { useEffect, useRef } from 'react';

/**
 * Which system-keyboard field (notes, workout name) holds focus, as a spotlight group for FocusDim:
 * while one is focused, everything else on the screen darkens, as for keypad fields. Driven by
 * the input's own native focus/blur events (in order), and a blur clears only its own group, so
 * focus moving A → B can't leave the screen lit or dark.
 */
let group: string | null = null;
const listeners = new Set<() => void>();
const set = (g: string | null) => {
  if (g === group) return;
  group = g;
  listeners.forEach((l) => l());
};

export const textSpotlight = {
  group: () => group,
  /** A field took focus. */
  focus: (g: string) => set(g),
  /** A field lost focus: clears only if it is still the lit one. */
  blur: (g: string) => {
    if (group === g) set(null);
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
};

/** Spread onto a TextInput: its focus lights `id` and darkens the rest. Unmount clears it. */
export function useTextSpotlight(id: string | undefined, handlers: { onFocus?: () => void; onBlur?: () => void } = {}) {
  const latest = useRef({ id, handlers });
  latest.current = { id, handlers };
  useEffect(
    () => () => {
      if (id !== undefined) textSpotlight.blur(id);
    },
    [id],
  );
  return {
    onFocus: () => {
      const { id: g, handlers: h } = latest.current;
      if (g !== undefined) textSpotlight.focus(g);
      h.onFocus?.();
    },
    onBlur: () => {
      const { id: g, handlers: h } = latest.current;
      if (g !== undefined) textSpotlight.blur(g);
      h.onBlur?.();
    },
  };
}
