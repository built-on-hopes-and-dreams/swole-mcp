import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

/** Claims we rely on from a Supabase Auth access token (https://supabase.com/docs/guides/auth/jwt-fields). */
export interface AuthClaims {
  sub: string;
  email?: string;
  role?: string;
  /** Set on tokens issued to OAuth clients (e.g. the future MCP server). */
  client_id?: string;
  app_metadata?: { provider?: string; providers?: string[] };
}

export type TokenVerifier = (token: string) => Promise<AuthClaims>;

/**
 * Verifies Supabase access tokens locally against the project's JWKS (asymmetric ES256 keys).
 * jose caches the key set and refetches on unknown `kid` (key rotation), per
 * https://supabase.com/docs/guides/auth/signing-keys.
 */
export function supabaseTokenVerifier(supabaseUrl: string, keys?: JWTVerifyGetKey): TokenVerifier {
  const issuer = `${supabaseUrl}/auth/v1`;
  let jwks = keys; // created on first use so the app boots (and /health works) without SUPABASE_URL
  return async (token) => {
    jwks ??= createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`), { cacheMaxAge: 10 * 60_000 });
    const { payload } = await jwtVerify<AuthClaims>(token, jwks, { issuer, audience: 'authenticated' });
    if (!payload.sub) throw new Error('token has no sub');
    return payload as AuthClaims;
  };
}
