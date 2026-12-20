import { createStore } from 'zustand/vanilla';

/**
 * The Undo snackbar (lifestyle principle 10, 2.10): every destructive or bulk action the user takes
 * says what it did at the bottom of the screen, with Undo. One shows at a time; a newer action
 * replaces it (its own Undo is the one that matters now). RN-free, so actions and tests post
 * without a component; `SnackbarHost` draws it.
 */
export interface Snack {
  /** What happened, in a few words ("Deleted Roti", "Copied 4 foods to Tuesday"). */
  message: string;
  /** Puts it back. The snackbar closes when it is pressed. */
  undo: () => Promise<unknown> | void;
  /** How long it stays, ms. Default SNACK_MS. */
  ttlMs?: number;
}

/** Long enough to read the line and reach the button. */
export const SNACK_MS = 6000;

export function createSnackbar() {
  let seq = 0;
  const store = createStore<{ snack: (Snack & { seq: number }) | null }>(() => ({ snack: null }));
  const show = (s: Snack) => store.setState({ snack: { ...s, seq: ++seq } });
  const dismiss = (at?: number) => store.setState(({ snack }) => ({ snack: at === undefined || snack?.seq === at ? null : snack }));
  return Object.assign(store, { show, dismiss });
}

export const snackbar = createSnackbar();
