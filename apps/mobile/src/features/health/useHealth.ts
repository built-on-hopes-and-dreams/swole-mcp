import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import type { HealthLink } from './link';
import type { Availability, Grants, HealthStore } from './store';

export interface HealthStatus {
  availability: Availability;
  grants: Grants;
  backgroundSupported: boolean;
}

/**
 * What the platform says now: whether its store is there, what the user allowed and whether it can read
 * in the background. Asked again when the link changes and whenever the app comes back to the front
 * (the user may have changed access in the platform's own settings). Null until the first answer.
 */
export function useHealthStatus(store: HealthStore | null, link: HealthLink | null): HealthStatus | null {
  const [status, setStatus] = useState<HealthStatus | null>(null);
  useEffect(() => {
    if (!store) return;
    let live = true;
    const read = async () => {
      const availability = await store.availability();
      const ready = availability === 'available';
      const next: HealthStatus = {
        availability,
        grants: ready ? await store.granted() : { read: [], write: [], background: false, history: false },
        backgroundSupported: ready ? await store.backgroundSupported() : false,
      };
      if (live) setStatus(next);
    };
    void read();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && void read());
    return () => {
      live = false;
      sub.remove();
    };
  }, [store, link?.linkedAt, link?.writes.join(','), link?.lastRunAt]);
  return status;
}
