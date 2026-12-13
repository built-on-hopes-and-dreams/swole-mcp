import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { OAUTH_QUERY_PARAMS, type OAuthProviderId } from '@swole/shared';
import { OAUTH_CALLBACK_PATH } from './constants';
import { authErrorMessage } from './errors';
import { supabase } from './supabase';


export type OAuthResult = { ok: true } | { ok: false; cancelled: boolean; message?: string };

/**
 * Provider-agnostic OAuth via Supabase + system browser auth session (PKCE).
 * Docs: https://supabase.com/docs/guides/auth/native-mobile-deep-linking?platform=react-native
 * Success is observed through the session store (SIGNED_IN), not returned data.
 */
export async function signInWithOAuth(provider: OAuthProviderId): Promise<OAuthResult> {
  const redirectTo = Linking.createURL(OAUTH_CALLBACK_PATH); // swole://auth/callback
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo, skipBrowserRedirect: true, queryParams: OAUTH_QUERY_PARAMS[provider] },
  });
  if (error || !data.url) return { ok: false, cancelled: false, message: authErrorMessage(error) };

  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== 'success') return { ok: false, cancelled: true };

  const { queryParams } = Linking.parse(result.url);
  const code = typeof queryParams?.code === 'string' ? queryParams.code : null;
  if (!code) {
    const message = queryParams?.error_description ?? queryParams?.error;
    return { ok: false, cancelled: false, message: typeof message === 'string' ? message : 'Sign-in failed' };
  }
  const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
  return exchangeError ? { ok: false, cancelled: false, message: authErrorMessage(exchangeError) } : { ok: true };
}
