import { createContext, useContext } from 'react';

/**
 * Space at the bottom of the screen that something floating covers (the In progress workout bar).
 * Screens and lists add it to their bottom padding, so their last rows can scroll clear of it.
 * The layout that draws the floating thing provides it; 0 when nothing floats.
 */
const OverlayInset = createContext(0);

export const OverlayInsetProvider = OverlayInset.Provider;

export const useOverlayInset = () => useContext(OverlayInset);
