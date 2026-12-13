/**
 * Keystroke buffer for a store (ADR 0013). Holds the latest pending edit per field outside React
 * state, so typing renders nothing; `commit` applies them all, in the order they were last made,
 * as one update. Commits by itself once typing pauses for `idleMs`.
 */
export function createTypingBuffer<T>(apply: (fns: ((doc: T) => T)[]) => void, idleMs: number) {
  const pending = new Map<string, (doc: T) => T>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const commit = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (pending.size === 0) return;
    const fns = [...pending.values()];
    pending.clear();
    apply(fns);
  };
  const type = (key: string, fn: (doc: T) => T) => {
    pending.delete(key); // re-insert: order follows the last edit
    pending.set(key, fn);
    if (timer) clearTimeout(timer);
    timer = setTimeout(commit, idleMs);
  };
  return { type, commit, get size() { return pending.size; } };
}
