import { isAuthRetryableFetchError } from '@supabase/supabase-js';

export const OFFLINE_MESSAGE = "Can't reach Swole right now. Check your connection and try again.";

/** User-facing text for an auth error. Network failures never leak transport details. */
export function authErrorMessage(error: unknown): string {
  if (isAuthRetryableFetchError(error)) return OFFLINE_MESSAGE;
  if (error instanceof TypeError) return OFFLINE_MESSAGE; // fetch() network failure
  if (error instanceof Error && error.message) return error.message;
  return 'Something went wrong. Try again.';
}
