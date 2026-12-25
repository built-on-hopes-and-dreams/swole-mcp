import { useSyncExternalStore } from 'react';
import Storage from 'expo-sqlite/kv-store';

const KEY = 'theme';
const listeners = new Set<() => void>();
/** Read before the first frame, so the app never opens in another theme. */
let chosen = Storage.getItemSync(KEY);

/** The id of the theme chosen on this phone; null until one is. */
export const useChosenTheme = () =>
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => chosen,
  );

/** The whole app changes at once. The choice belongs to the phone, signed in or not. */
export function chooseTheme(id: string) {
  chosen = id;
  Storage.setItemSync(KEY, id);
  listeners.forEach((fn) => fn());
}
