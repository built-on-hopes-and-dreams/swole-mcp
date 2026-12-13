/**
 * Paces haptic ticks (lib/haptics.ts). Kinds that fire in streams (a flung dial, a dragged card
 * passing slots) get a minimum gap, so a fast fling ticks like a mouse wheel's detents up to a
 * rate the motor can render, never a continuous buzz. One-off kinds (a key, a tick) always play.
 * Pure, so it is unit tested without the native module.
 */
export function createHapticPace<K extends string>({
  play,
  minGapMs,
  now = Date.now,
}: {
  play: (kind: K) => void;
  /** Minimum time between two plays of the same kind; kinds not listed are never skipped. */
  minGapMs: Partial<Record<K, number>>;
  now?: () => number;
}) {
  const last = new Map<K, number>();
  return (kind: K) => {
    const gap = minGapMs[kind];
    if (gap) {
      const t = now();
      const prev = last.get(kind);
      if (prev !== undefined && t - prev < gap) return;
      last.set(kind, t);
    }
    play(kind);
  };
}
