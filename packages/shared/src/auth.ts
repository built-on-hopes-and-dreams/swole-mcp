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

/**
 * Body of every non-2xx API response. A 401 means "this access token won't do": the app asks the sign-in
 * server for a new one, and only that server ends a session (ADR 0072). A server that can't tell (it couldn't
 * fetch the keys it checks tokens with) answers 503 `sign_in_unchecked`, never 401.
 */
export const apiErrorSchema = z.object({
  error: z.enum(['unauthorized', 'forbidden', 'not_found', 'bad_request', 'conflict', 'rate_limited', 'internal', 'unavailable', 'upgrade_required']),
  /** Machine-readable reason, e.g. 'username_taken', 'username_locked', 'profile_incomplete'. */
  code: z.string().optional(),
  message: z.string(),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

/** The 503's code when the server couldn't check who is calling: nothing is wrong with the session. */
export const SIGN_IN_UNCHECKED = 'sign_in_unchecked';

/**
 * Account deletion (build spec §11): POST /v1/account/delete. The user confirms by typing their
 * username, or this word when they never chose one. Rows, storage folders and the sign-in are
 * deleted; every device of the account gets a 401 with code `account_deleted` and forgets its data.
 */
export const DELETE_ACCOUNT_WORD = 'delete';
export const deleteAccountRequestSchema = z.strictObject({ confirm: z.string().trim().min(1).max(40) });
export type DeleteAccountRequest = z.infer<typeof deleteAccountRequestSchema>;
export const deleteAccountResponseSchema = z.object({ deleted: z.literal(true) });
export type DeleteAccountResponse = z.infer<typeof deleteAccountResponseSchema>;
/** The 401 code a deleted account's devices get: sign out and delete the account's data on the phone. */
export const ACCOUNT_DELETED = 'account_deleted';
