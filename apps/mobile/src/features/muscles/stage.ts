/**
 * One live 3D body at a time, in the whole app (ADR 0067). A body asks for the stage while it can be
 * seen; the latest one to ask has it, and when that one leaves, the one before gets it back. The others
 * hold no graphics memory.
 */
export interface Stage {
  enter(id: symbol): void;
  leave(id: symbol): void;
  /** Who is on it. */
  on(): symbol | null;
  subscribe(fn: () => void): () => void;
}

export function createStage(): Stage {
  let waiting: symbol[] = [];
  const listeners = new Set<() => void>();
  const set = (next: symbol[]) => {
    const was = waiting.at(-1);
    waiting = next;
    if (was !== waiting.at(-1)) for (const fn of [...listeners]) fn();
  };
  return {
    enter: (id) => set([...waiting.filter((w) => w !== id), id]),
    leave: (id) => set(waiting.filter((w) => w !== id)),
    on: () => waiting.at(-1) ?? null,
    subscribe(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
}

export const stage = createStage();
