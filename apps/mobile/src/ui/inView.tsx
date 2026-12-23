import { createContext, use, useEffect, useRef, useState, type ComponentRef } from 'react';
import { View, useWindowDimensions } from 'react-native';

/** Tells whoever listens that the page around it moved. Given by the page's scroll view. */
export interface PageMoves {
  subscribe(fn: () => void): () => void;
}
export const PageMovesContext = createContext<PageMoves | null>(null);

export function createPageMoves(): PageMoves & { moved(): void } {
  const listeners = new Set<() => void>();
  return {
    subscribe(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    moved: () => listeners.forEach((fn) => fn()),
  };
}

/** How often a moving page is measured, ms. */
const EVERY = 150;

/**
 * Whether `ref` is on the screen or within `margin` px of it, for something too heavy to keep while it
 * isn't. On a page that doesn't scroll it always is. Attach `onLayout` to the same view.
 */
export function useInView(margin: number) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const page = use(PageMovesContext);
  const { height } = useWindowDimensions();
  const [inView, setInView] = useState(page === null);
  const measure = useRef(() => {});
  measure.current = () =>
    ref.current?.measureInWindow((_x, y, _w, h) => {
      if (page) setInView(h > 0 && y < height + margin && y + h > -margin);
    });
  useEffect(() => {
    if (!page) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    // Measured a beat after a move, and again after the last one, so it ends right.
    const off = page.subscribe(() => {
      timer ??= setTimeout(() => {
        timer = null;
        measure.current();
      }, EVERY);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [page]);
  return { ref, inView, onLayout: () => measure.current() };
}
