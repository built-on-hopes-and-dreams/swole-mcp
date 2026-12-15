import { useEffect, useSyncExternalStore } from 'react';
import { useModel, type ModelKind } from './registry';

/**
 * A model loaded into memory once its files are on the phone, shared by every screen: loaded when
 * the download is ready, freed when it is removed. Loading takes a while (seconds for the
 * assistant), so screens get null until it is done, and null again if it fails to load.
 */
interface Slot<T> {
  value: T | null;
  loading: Promise<void> | null;
  listeners: Set<() => void>;
}
const slots = new Map<ModelKind, Slot<unknown>>();
function slotOf<T>(kind: ModelKind): Slot<T> {
  let s = slots.get(kind);
  if (!s) slots.set(kind, (s = { value: null, loading: null, listeners: new Set() }));
  return s as Slot<T>;
}
const notify = (s: Slot<unknown>) => s.listeners.forEach((f) => f());

export function useLoadedModel<T extends { dispose: () => void }>(kind: ModelKind, load: () => Promise<T>): T | null {
  const ready = useModel(kind).state.status === 'ready';
  const slot = slotOf<T>(kind);
  useEffect(() => {
    if (ready) {
      if (slot.value || slot.loading) return;
      const loading = load()
        .then((v) => {
          // Removed while loading: free it at once.
          if (slot.loading !== loading) return v.dispose();
          slot.value = v;
        })
        .catch((e: unknown) => console.warn(`[models] loading the ${kind} model failed:`, e))
        .finally(() => {
          if (slot.loading === loading) slot.loading = null;
          notify(slot);
        });
      slot.loading = loading;
    } else if (slot.value || slot.loading) {
      slot.loading = null;
      slot.value?.dispose();
      slot.value = null;
      notify(slot);
    }
    // `load` is a module function per kind; the slot is shared across screens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, kind]);
  return useSyncExternalStore(
    (fn) => {
      slot.listeners.add(fn);
      return () => slot.listeners.delete(fn);
    },
    () => (ready ? slot.value : null),
  );
}
