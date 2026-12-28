import { isAuthApiError, isAuthSessionMissingError } from '@supabase/supabase-js';

/**
 * Who may end a sign-in (ADR 0072): the sign-in server, by refusing to renew it for a reason that is about the
 * session. Everything else (no network, a server that is down, busy or asleep, a proxy's page, a rate limit) is
 * no answer, and the sign-in stays. supabase-js would take any answer below 500 for a refusal and delete the
 * session, so what isn't one reaches it as a 503, which it tries again.
 */
export const RENEWAL = /\/token\?(.*&)?grant_type=refresh_token(&|$)/;

/** Supabase Auth's reasons that no later try can change (its error codes; `validation_failed` is a token it never gave out). */
const ENDS = new Set(['refresh_token_not_found', 'refresh_token_already_used', 'session_not_found', 'session_expired', 'user_banned', 'user_not_found', 'validation_failed']);

/** Whether the server's answer to a renewal is one: a new session, or a refusal for a reason above. */
async function answers(res: Response): Promise<boolean> {
  const body = (await res.clone().json().catch(() => null)) as Record<string, unknown> | null;
  if (typeof body !== 'object' || body === null) return false;
  if (res.ok) return typeof body.access_token === 'string' && typeof body.refresh_token === 'string' && !!body.expires_in && typeof (body.user as { id?: unknown } | null)?.id === 'string';
  // The API version supabase-js asks for says it in `code`; the one before, in `error_code` beside a numeric `code`.
  const code = typeof body.error_code === 'string' ? body.error_code : body.code;
  return res.status < 500 && typeof code === 'string' && ENDS.has(code);
}

export const urlOf = (input: Parameters<typeof fetch>[0]): string => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);

/** The fetch supabase-js uses. */
export const verdictFetch =
  (send: typeof fetch): typeof fetch =>
  async (input, init) => {
    const res = await send(input, init);
    if (!RENEWAL.test(urlOf(input)) || (await answers(res))) return res;
    return new Response(JSON.stringify({ message: `The sign-in server gave no answer (${res.status})` }), { status: 503, headers: { 'Content-Type': 'application/json' } });
  };

/** Longer than supabase-js goes on trying: a renewal that never ends (it can, when the secure store fails in the middle) is no answer either. */
export const NO_ANSWER_MS = 45_000;

/** Whether an error of supabase-js means the session is over, rather than that it couldn't be renewed now. */
export const endsSession = (error: unknown): boolean => isAuthSessionMissingError(error) || (isAuthApiError(error) && ENDS.has(error.code ?? ''));
