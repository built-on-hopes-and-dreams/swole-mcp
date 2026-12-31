import { onlineManager } from '@tanstack/react-query';
import { CommandError } from '@swole/shared';
import { ApiError } from '../../api/request';
import { Said } from '../../lib/said';
import { notices } from './notices';

export const LATER = 'Try again in a moment.';

/**
 * Why something the user did or opened failed, as far as they can act on it (ADR 0103): the rule that refused it,
 * or what to do now. What happened in the app or on our side goes to the log, never to the screen.
 */
export function whyFailed(e: unknown): string {
  if (e instanceof Said) return e.message;
  if (e instanceof CommandError) {
    // These say which row by its id, for an agent to act on.
    if (e.code === 'not_found') return 'It was deleted in the meantime.';
    if (e.code === 'stale' || (e.code === 'conflict' && e.detail.table)) return 'It was changed somewhere else in the meantime. Open it again to see how it is now.';
    return e.code === 'internal' ? LATER : e.message;
  }
  const status = (e as { status?: unknown } | null)?.status;
  // No answer came: the API client's error, or the engine's.
  if (status === 0) return onlineManager.isOnline() ? LATER : "You're offline. Connect, then try again.";
  if (e instanceof ApiError && e.status < 500) return e.message;
  if (/disk is full/i.test(String((e as { message?: unknown } | null)?.message))) return 'Your phone is out of space. Free some up, then try again.';
  return LATER;
}

/**
 * Says that a change the user made didn't save, and why (ADR 0081). Every change that isn't awaited by a form ends
 * here when it fails, never in the log alone: a tap that does nothing and says nothing reads as a broken app.
 */
export function notSaved(what: string, e: unknown) {
  console.warn(`[not saved] ${what}:`, e);
  notices.show({ key: `not-saved:${what}`, group: 'not-saved', title: "That didn't save", body: whyFailed(e) });
}
/** `notSaved` as a promise's catch. */
export const notSavedAs = (what: string) => (e: unknown) => notSaved(what, e);
