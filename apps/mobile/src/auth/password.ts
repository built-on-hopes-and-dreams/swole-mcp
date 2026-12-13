import type { Credentials } from '@swole/shared';
import { authErrorMessage } from './errors';
import { supabase } from './supabase';

export type PasswordMode = 'sign-in' | 'sign-up';

/** Email/password. With email confirmation off, sign-up returns a session → SIGNED_IN. */
export async function submitPassword(mode: PasswordMode, { email, password }: Credentials): Promise<string | null> {
  try {
    const { data, error } =
      mode === 'sign-in'
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({ email, password });
    if (error) return authErrorMessage(error);
    if (!data.session) return 'Check your inbox to confirm your email, then sign in.';
    return null;
  } catch (e) {
    return authErrorMessage(e);
  }
}
