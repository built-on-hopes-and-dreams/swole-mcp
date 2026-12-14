import type { ReactNode } from 'react';
import { createStore } from 'zustand/vanilla';

/**
 * In-app notices (ADR 0024): a small queue any feature can post to, drawn by `NoticeHost` at the
 * top of the screen. RN-free, so features and tests post without a component.
 *
 * - `key` names the notice: posting the same key again replaces it in place, and `dismiss(key)`
 *   takes it down (a PR notice uses its set's id, so resetting the set clears it).
 * - `group` keeps one notice per kind of news on screen: a newer one replaces older ones of the
 *   same group instead of queueing behind them (ticking sets fast never builds a backlog).
 * - One notice shows at a time; others wait their turn.
 */
export interface Notice {
  key: string;
  group?: string;
  /** Drawn before the text: a medal, a glyph. */
  lead?: ReactNode;
  title: string;
  body?: string;
  /** How long it stays, ms. Default NOTICE_MS. */
  ttlMs?: number;
  /** Tapping the notice runs this, then dismisses it. Without it a tap only dismisses. */
  onPress?: () => void;
  /** Read out for screen readers in place of title + body. */
  accessibilityLabel?: string;
}

export const NOTICE_MS = 4000;

export interface NoticeState {
  queue: (Notice & { seq: number })[];
}

export function createNotices() {
  let seq = 0;
  const store = createStore<NoticeState>(() => ({ queue: [] }));
  const show = (n: Notice) =>
    store.setState(({ queue }) => {
      const same = queue.findIndex((q) => q.key === n.key);
      const next = { ...n, seq: ++seq };
      if (same !== -1) return { queue: queue.map((q, i) => (i === same ? next : q)) };
      const kept = n.group ? queue.filter((q) => q.group !== n.group) : queue;
      return { queue: [...kept, next] };
    });
  const dismiss = (key: string) => store.setState(({ queue }) => (queue.some((q) => q.key === key) ? { queue: queue.filter((q) => q.key !== key) } : { queue }));
  const clear = (group?: string) => store.setState(({ queue }) => ({ queue: group ? queue.filter((q) => q.group !== group) : [] }));
  return Object.assign(store, { show, dismiss, clear });
}

/** The app's notices. */
export const notices = createNotices();
