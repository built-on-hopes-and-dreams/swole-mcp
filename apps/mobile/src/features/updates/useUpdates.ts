import { useStore } from 'zustand';
import { SYNC_PROTOCOL } from '@swole/shared';
import { updater } from './phone';
import { barOf, heldBy, offerOf, type Bar, type Offer } from './updater';

// The decisions make a new object each time; read as text, a screen renders only when what it shows changed.
const same = <T>(pick: () => T): T => JSON.parse(useStore(updater, () => JSON.stringify(pick()))) as T;

/** What there is to do about an update now, null when there is nothing. */
export const useOffer = (): Offer | null => same(() => offerOf(updater.getState()));
/** What the bar over the tabs says, null for no bar. */
export const useUpdateBar = (): Bar | null => same(() => barOf(updater.getState()));
/** The offer that holds the app at the update screen (ADR 0085), null when the app goes on. */
export const useHeld = (): Offer | null => same(() => heldBy(updater.getState(), SYNC_PROTOCOL));
