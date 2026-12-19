import { useStore } from 'zustand';
import type { Medal } from '@swole/shared';
import { useUserScope } from '../../user/UserScope';

/** Medals so far in the running workout, and the best of them. */
export function useLiveRecordCount(): { count: number; best: Medal | null } {
  const { liveRecords } = useUserScope();
  const count = useStore(liveRecords, (s) => s.count);
  const best = useStore(liveRecords, (s) => s.best);
  return { count, best };
}
