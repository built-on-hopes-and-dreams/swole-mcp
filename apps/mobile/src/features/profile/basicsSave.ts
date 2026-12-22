/**
 * What the Basics step shows when its save fails, and whether the username is kept: one the server
 * saved but whose row hasn't reached the phone (SavedNotShownError) is locked like a saved one, since
 * another name would be refused as `username_locked`.
 */
import { CommandError } from '@swole/shared';
import { SavedNotShownError } from '../../data/engine';

export function basicsSaveFailure(e: unknown): { message: string; keepName: boolean } {
  if (e instanceof SavedNotShownError) return { message: e.message, keepName: true };
  if (e instanceof CommandError && e.code === 'conflict' && e.detail.reason === 'taken') return { message: 'That username was just taken. Try another.', keepName: false };
  return { message: e instanceof Error ? e.message : 'Could not save', keepName: false };
}
