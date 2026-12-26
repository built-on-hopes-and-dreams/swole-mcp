import { CommandError } from '@swole/shared';
import { notices } from './notices';

/** Why a change didn't save, in the user's words: the rule that refused it, or that the fault is ours. */
export function whyNotSaved(e: unknown): string {
  if (e instanceof CommandError) {
    // These say which row by its id, for an agent to act on.
    if (e.code === 'not_found') return 'It was deleted in the meantime.';
    if (e.code === 'stale' || (e.code === 'conflict' && e.detail.table)) return 'It was changed somewhere else in the meantime. Open it again to see how it is now.';
    if (e.code !== 'internal') return e.message;
  }
  return 'Something went wrong on this phone, and nothing was changed. Try again; if it keeps failing, close Swole and open it.';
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
