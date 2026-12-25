import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from 'jose';

/** Claims we rely on from a Supabase Auth access token (https://supabase.com/docs/guides/auth/jwt-fields). */
export interface AuthClaims {
  sub: string;
  email?: string;
  role?: string;
  /** Set on tokens issued to OAuth clients (e.g. the future MCP server). */
  client_id?: string;
  app_metadata?: { provider?: string; providers?: string[] };
}

/** Rejects with `KeysUnavailable` when it can't tell; with anything else, the token is no good. */
export type TokenVerifier = (token: string) => Promise<AuthClaims>;

/** The project's public keys couldn't be fetched, so no token can be judged: says nothing about the caller. */
export class KeysUnavailable extends Error {
  constructor(cause: unknown) {
    super("couldn't fetch the sign-in keys", { cause });
    this.name = 'KeysUnavailable';
  }
}

const AGAIN_MS = 400;
/** The keys, or `KeysUnavailable`. The key set has no key for this token: that is the token's fault. */
const orUnavailable =
  (keys: JWTVerifyGetKey): JWTVerifyGetKey =>
  async (header, token) => {
    // A server that just woke may have no network for a moment, so one failed fetch is tried once more, a little later.
    for (let again = true; ; again = false)
      try {
        return await keys(header, token);
      } catch (e) {
        if (e instanceof errors.JWKSNoMatchingKey || e instanceof errors.JWKSMultipleMatchingKeys || e instanceof errors.JOSENotSupported) throw e;
        if (!again) throw new KeysUnavailable(e);
        await new Promise((r) => setTimeout(r, AGAIN_MS));
      }
  };

/**
 * Verifies Supabase access tokens locally against the project's JWKS (asymmetric ES256 keys).
 * jose caches the key set and refetches on unknown `kid` (key rotation), per
 * https://supabase.com/docs/guides/auth/signing-keys.
 */
export function supabaseTokenVerifier(supabaseUrl: string, keys?: JWTVerifyGetKey): TokenVerifier {
  const issuer = `${supabaseUrl}/auth/v1`;
  let jwks = keys && orUnavailable(keys); // created on first use so the app boots (and /health works) without SUPABASE_URL
  return async (token) => {
    jwks ??= orUnavailable(createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`), { cacheMaxAge: 10 * 60_000 }));
    const { payload } = await jwtVerify<AuthClaims>(token, jwks, { issuer, audience: 'authenticated' });
    if (!payload.sub) throw new Error('token has no sub');
    return payload as AuthClaims;
  };
}
