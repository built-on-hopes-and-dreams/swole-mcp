import { useEffect, useState } from 'react';
import { createStore, type StoreApi } from 'zustand';

/**
 * A value from the screen kept current for content that renders elsewhere: a `DialogHost` sheet
 * renders at the app root, outside the user scope and the screen's own renders, so it reads the
 * value from this store (`useStore(store, (s) => s.value)`) and sees it change while it is open.
 */
export function useLiveValue<T>(value: T): StoreApi<{ value: T }> {
  const [store] = useState(() => createStore<{ value: T }>(() => ({ value })));
  useEffect(() => store.setState({ value }), [store, value]);
  return store;
}
