/**
 * Which engine is in use for each user (lifestyle 2.8: the background task "runs without React or
 * UserScope"). The signed-in screens hold their engine while signed in; a background run holds one
 * while it runs, opening the user's file only when nothing has it open, and closing it after unless a
 * screen took it up meanwhile. One engine per file: two would number their changes apart and push the
 * same mutation ids.
 */
import type { Engine } from './engine';

export function engineRegistry(o: { open: (userId: string) => Engine; close: (userId: string) => void }) {
  const live = new Map<string, { engine: Engine; holders: number }>();

  /** Marks an engine in use until the returned release. */
  const hold = (engine: Engine): (() => void) => {
    const cur = live.get(engine.owner);
    live.set(engine.owner, { engine, holders: (cur?.engine === engine ? cur.holders : 0) + 1 });
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const e = live.get(engine.owner);
      if (e?.engine !== engine) return;
      if (e.holders > 1) live.set(engine.owner, { engine, holders: e.holders - 1 });
      else live.delete(engine.owner);
    };
  };

  return {
    hold,
    /** The engine in use for this user, if any. */
    engineOf: (userId: string): Engine | null => live.get(userId)?.engine ?? null,
    /**
     * The user's engine, held from this moment until release: the one in use (a background run's
     * included), else one opened for it. Taking and holding are one step, so a run that ends in between
     * can't close the engine the caller just got.
     */
    take(userId: string): { engine: Engine; release: () => void } {
      const engine = live.get(userId)?.engine ?? o.open(userId);
      return { engine, release: hold(engine) };
    },
    /** Runs `fn` on the user's engine in use, else on one opened for it and closed after (unless a screen holds it by then). */
    async withEngine<T>(userId: string, fn: (engine: Engine) => Promise<T>): Promise<T> {
      const existing = live.get(userId)?.engine ?? null;
      const engine = existing ?? o.open(userId);
      const release = hold(engine);
      try {
        return await fn(engine);
      } finally {
        release();
        if (!existing && !live.has(userId)) {
          engine.stop();
          o.close(userId);
        }
      }
    },
  };
}
