/**
 * When the phone's connection is a new one: it is back online, or it moved to another network without a moment offline
 * (from the gym's wifi to mobile data). Calls begun before are on a connection that is gone, and what waits can go now.
 * Fed by query-runtime.ts, the one place that hears the phone; it hears for as long as someone listens to onlineManager.
 */
import { onlineManager } from '@tanstack/react-query';

const movedFns = new Set<() => void>();
let on: string | null = null;

/** What the phone says of its network now. */
export function networkIs(s: { isConnected?: boolean; type?: string }): void {
  const before = on;
  on = s.isConnected ? (s.type ?? null) : null;
  if (before && on && before !== on) for (const fn of [...movedFns]) fn();
}

/** Calls `fn` each time the connection is a new one. Returns stop. */
export function onReconnect(fn: () => void): () => void {
  const online = onlineManager.subscribe((is) => is && fn());
  // One of its own each time: the same function may listen twice.
  const moved = () => fn();
  movedFns.add(moved);
  return () => {
    online();
    movedFns.delete(moved);
  };
}
