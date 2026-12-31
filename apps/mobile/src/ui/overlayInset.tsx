import { useIsFocused } from 'expo-router';
import { createContext, useContext, useEffect } from 'react';
import { createStore } from 'zustand/vanilla';

/**
 * Space at the bottom of the screen that something floating covers (the In progress workout bar).
 * Screens and lists add it to their bottom padding, so their last rows can scroll clear of it.
 * The layout that draws the floating thing provides it; 0 when nothing floats.
 */
const OverlayInset = createContext(0);

export const OverlayInsetProvider = OverlayInset.Provider;

export const useOverlayInset = () => useContext(OverlayInset);

/** How much of the bottom the dock of the page in front covers: what floats over the whole app (the snackbar) stands above it. */
export const dockRoom = createStore(() => 0);

/** Drawn by a Screen with a dock. */
export function DockRoom({ height }: { height: number }) {
  const front = useIsFocused();
  useEffect(() => {
    if (!front) return;
    dockRoom.setState(height, true);
    return () => dockRoom.setState(0, true);
  }, [front, height]);
  return null;
}
