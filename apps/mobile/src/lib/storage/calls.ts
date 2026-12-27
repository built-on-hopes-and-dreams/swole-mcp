/**
 * One call to the storage server that can't wait for ever. React Native's HTTP client has no limit of its own, so a
 * call on a connection that went quiet (the gym's wifi left behind in the middle of an upload) would hold its queue
 * until the app is opened anew. It ends, aborted, when no answer came in time, and at once when the phone's connection
 * is a new one (lib/connection.ts). RN-free, for tests.
 */
import type { Http, HttpResponse } from './tus';

/** Any call but a piece of a file. */
export const CALL_MS = 90_000;
/** One piece of a file, 6 MB: ten minutes still lets a line of 100 kbit/s through. */
export const PIECE_MS = 600_000;

export class NoAnswerError extends Error {
  constructor(why: string) {
    super(why);
    this.name = 'NoAnswerError';
  }
}

export function endingHttp(d: {
  fetch: (url: string, init: { method: string; headers: Record<string, string>; body?: Uint8Array; signal: AbortSignal }) => Promise<{ status: number; headers: { get(name: string): string | null }; text(): Promise<string> }>;
  /** Calls `fn` each time the connection is a new one; returns stop. */
  onReconnect: (fn: () => void) => () => void;
}): Http {
  return (method, url, headers, body) =>
    new Promise<HttpResponse>((resolve, reject) => {
      const controller = new AbortController();
      let over = false;
      const settle = () => {
        if (over) return false;
        over = true;
        clearTimeout(late);
        stop();
        return true;
      };
      // Ended here whether or not the client heeds the signal.
      const end = (why: string) => {
        if (!settle()) return;
        reject(new NoAnswerError(why));
        controller.abort();
      };
      const late = setTimeout(() => end('Storage gave no answer in time'), body ? PIECE_MS : CALL_MS);
      const stop = d.onReconnect(() => end('The connection it was on is gone'));
      void (async () => {
        const res = await d.fetch(url, { method, headers, body, signal: controller.signal });
        // Its words too, under the same limit.
        const text = await res.text();
        return { status: res.status, header: (n: string) => res.headers.get(n), text: async () => text };
      })().then(
        (r) => settle() && resolve(r),
        (e: unknown) => settle() && reject(e),
      );
    });
}
