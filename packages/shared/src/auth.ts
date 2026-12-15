import { z } from 'zod';

/**
 * Sign-in methods, as data. Adding a provider = enable it in Supabase (supabase/config.toml)
 * + add an entry here (+ a glyph in the theme). No screen or flow code changes.
 * `oauth` ids must be Supabase provider ids (https://supabase.com/docs/guides/auth/social-login).
 */
export const AUTH_METHODS = [
  { id: 'google', kind: 'oauth', label: 'Google', glyph: 'provider.google' },
  { id: 'email', kind: 'password', label: 'Email', glyph: 'provider.email' },
] as const;

export type AuthMethod = (typeof AUTH_METHODS)[number];
export type OAuthMethod = Extract<AuthMethod, { kind: 'oauth' }>;
export type OAuthProviderId = OAuthMethod['id'];

export const oauthMethods = AUTH_METHODS.filter((m): m is OAuthMethod => m.kind === 'oauth');

/**
 * Extra query params per provider on the authorize URL.
 * Google `prompt=select_account` always shows the account chooser, so signing out and back in
 * never silently reuses the last Google account
 * (https://developers.google.com/identity/protocols/oauth2/web-server#creatingclient).
 */
export const OAUTH_QUERY_PARAMS: Record<OAuthProviderId, Record<string, string>> = {
  google: { prompt: 'select_account' },
};

export const PASSWORD_MIN_LENGTH = 8;

export const credentialsSchema = z.object({
  email: z.email('Enter a valid email'),
  password: z.string().min(PASSWORD_MIN_LENGTH, `At least ${PASSWORD_MIN_LENGTH} characters`),
});
export type Credentials = z.infer<typeof credentialsSchema>;

/** Body of every non-2xx API response. A 401 always means "session is invalid: sign out". */
export const apiErrorSchema = z.object({
  error: z.enum(['unauthorized', 'forbidden', 'not_found', 'bad_request', 'conflict', 'rate_limited', 'internal']),
  /** Machine-readable reason, e.g. 'username_taken', 'username_locked', 'profile_incomplete'. */
  code: z.string().optional(),
  message: z.string(),
});
export type ApiError = z.infer<typeof apiErrorSchema>;
