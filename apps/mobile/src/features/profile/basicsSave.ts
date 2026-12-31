/** What the Basics step shows when its save fails, in the user's words. */
import { CommandError } from '@swole/shared';
import { failed } from '../../ui/notice/notSaved';

export function basicsSaveFailure(e: unknown): string {
  if (e instanceof CommandError && e.code === 'conflict' && e.detail.reason === 'taken') return 'That username was just taken. Try another.';
  return failed('saving the first step', e);
}
