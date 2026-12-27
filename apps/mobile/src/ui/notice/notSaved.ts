import { CommandError } from '@swole/shared';
import { ApiError } from '../../api/request';
import { notices } from './notices';

/** Why a change didn't save, in the user's words: the rule that refused it, or that the fault is ours. */
export function whyNotSaved(e: unknown): string {
  if (e instanceof CommandError) {
    // These say which row by its id, for an agent to act on.
    if (e.code === 'not_found') return 'It was deleted in the meantime.';
    if (e.code === 'stale' || (e.code === 'conflict' && e.detail.table)) return 'It was changed somewhere else in the meantime. Open it again to see how it is now.';
    if (e.code !== 'internal') return e.message;
  }
  // The API client's, or the engine's when no answer came: what it sent may still arrive.
  if ((e as { status?: unknown } | null)?.status === 0) return "Can't reach Swole right now. Check your connection.";
  if (e instanceof ApiError) {
    if (e.status < 500) return e.message;
    return "Swole's server had a problem. Try again in a moment.";
  }
  return 'Something went wrong in the app, so nothing was changed. Try again.';
}

/**
 * Says that a change the user made didn't save, and why (ADR 0081). Every change that isn't awaited by a form ends
 * here when it fails, never in the log alone: a tap that does nothing and says nothing reads as a broken app.
 */
export function notSaved(what: string, e: unknown) {
  console.warn(`[not saved] ${what}:`, e);
  notices.show({ key: `not-saved:${what}`, group: 'not-saved', title: "That didn't save", body: whyNotSaved(e) });
}
/** `notSaved` as a promise's catch. */
export const notSavedAs = (what: string) => (e: unknown) => notSaved(what, e);
