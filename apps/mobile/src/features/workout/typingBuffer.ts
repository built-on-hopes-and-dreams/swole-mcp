/**
 * Keystroke buffer for a store (ADR 0013). Holds the latest pending edit per field outside React
 * state, so typing renders nothing. `commit` applies them all, in the order they were last made,
 * as one update. When typing pauses for `idleMs`, `onIdle` gets a preview of the result (to save
 * it to disk) without applying it, so a pause never re-renders the screen either.
 */
export function createTypingBuffer<T>({
  apply,
  onIdle,
  idleMs,
}: {
  apply: (run: (doc: T) => T) => void;
  onIdle?: (run: (doc: T) => T) => void;
  idleMs: number;
}) {
  const pending = new Map<string, (doc: T) => T>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const runner = () => {
    const fns = [...pending.values()];
    return (doc: T) => fns.reduce((acc, fn) => fn(acc), doc);
  };
  const commit = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (pending.size === 0) return;
    const run = runner();
    pending.clear();
    apply(run);
  };
  const type = (key: string, fn: (doc: T) => T) => {
    pending.delete(key); // re-insert: order follows the last edit
    pending.set(key, fn);
    if (timer) clearTimeout(timer);
    timer = onIdle
      ? setTimeout(() => {
          timer = null;
          if (pending.size) onIdle(runner());
        }, idleMs)
      : null;
  };
  /** The doc as it would be with every pending edit applied (nothing changes). */
  const preview = (doc: T) => runner()(doc);
  return {
    type,
    commit,
    preview,
    get size() {
      return pending.size;
    },
  };
}
