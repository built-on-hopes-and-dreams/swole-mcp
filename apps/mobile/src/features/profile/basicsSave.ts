/** What the Basics step shows when its save fails, in the user's words. */
import { CommandError } from '@swole/shared';
import { saveFailure } from '../sync/refusals';

export function basicsSaveFailure(e: unknown): string {
  if (e instanceof CommandError && e.code === 'conflict' && e.detail.reason === 'taken') return 'That username was just taken. Try another.';
  return saveFailure(e);
}
