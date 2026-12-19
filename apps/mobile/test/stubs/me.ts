// Stands in for src/user/me.ts in render tests: /me as the test sets it (data, loading, a refetch),
// with no API client behind it.
import { useSyncExternalStore } from 'react';

type MeState = { data: unknown; isError: boolean; isFetching: boolean; refetch: () => Promise<unknown> };
let state: MeState = { data: undefined, isError: false, isFetching: true, refetch: async () => undefined };
const fns = new Set<() => void>();

export const me = {
  set(patch: Partial<MeState>) {
    state = { ...state, ...patch };
    fns.forEach((f) => f());
  },
};
export const meQueryKey = ['me'] as const;
export const useMe = () =>
  useSyncExternalStore(
    (f) => (fns.add(f), () => fns.delete(f)),
    () => state,
  );
