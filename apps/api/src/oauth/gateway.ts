import { env } from '../env.js';
import { UNNAMED_AGENT } from '@swole/shared';

/** An OAuth client (an agent) as Supabase's OAuth server describes it. */
export interface OAuthClientInfo {
  id: string;
  name: string;
  uri: string | null;
  logoUri: string | null;
}

/** A pending sign-in, or only where to send the browser when the user already said yes before. */
export type Authorization =
  | { pending: true; id: string; client: OAuthClientInfo; redirectUri: string; scope: string; userId: string }
  | { pending: false; redirectUrl: string };

export interface Grant {
  client: OAuthClientInfo;
  scopes: string[];
  grantedAt: string;
}

/**
 * Supabase Auth's OAuth server endpoints that act for the signed-in user (their own token), as
 * auth-js calls them (`supabase.auth.oauth.*`). Injected so tests don't need Supabase.
 */
export interface OAuthGateway {
  authorization(userToken: string, id: string): Promise<Authorization>;
  decide(userToken: string, id: string, action: 'approve' | 'deny'): Promise<{ redirectUrl: string }>;
  grants(userToken: string): Promise<Grant[]>;
  revoke(userToken: string, clientId: string): Promise<void>;
}

export class GatewayError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/**
 * Supabase Auth's client (its server's ClientDetailsResponse): one shape, checked, never guessed. The
 * server leaves an empty string out of its JSON (`omitempty`: name, uri, logo_uri, an authorization's
 * scope), though auth-js types them as always there: absent is how it says empty, anything but text is a 502.
 */
type RawClient = { id?: unknown; name?: unknown; uri?: unknown; logo_uri?: unknown };
const text = (v: unknown, what: string): string => {
  if (typeof v !== 'string') throw new GatewayError(502, `Supabase Auth sent a client without ${what}`);
  return v;
};
const textOrEmpty = (v: unknown, what: string): string => (v === undefined ? '' : text(v, what));
const clientOf = (c: RawClient): OAuthClientInfo => {
  const id = text(c.id, 'an id');
  if (!id) throw new GatewayError(502, 'Supabase Auth sent a client without an id');
  const uri = textOrEmpty(c.uri, 'a readable uri');
  const logo = textOrEmpty(c.logo_uri, 'a readable logo uri');
  // A client registered without a name is a real case (dynamic registration); the page names it so.
  return { id, name: textOrEmpty(c.name, 'a readable name') || UNNAMED_AGENT, uri: uri || null, logoUri: logo || null };
};

export function supabaseOAuthGateway(supabaseUrl = env.supabaseUrl, apiKey = env.supabasePublishableKey, fetchImpl: typeof fetch = fetch): OAuthGateway {
  const call = async (token: string, method: string, path: string, body?: unknown) => {
    const res = await fetchImpl(`${supabaseUrl}/auth/v1${path}`, {
      method,
      headers: { apikey: apiKey, Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : null) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const raw = await res.text();
    let data: unknown = null;
    if (raw) {
      try {
        data = JSON.parse(raw);
      } catch {
        throw new GatewayError(502, `Supabase Auth answered ${res.status} with a body that is not JSON`);
      }
    }
    if (!res.ok) {
      const msg = (data as { msg?: string; message?: string; error_description?: string } | null) ?? {};
      throw new GatewayError(res.status, msg.msg ?? msg.message ?? msg.error_description ?? `Supabase Auth answered ${res.status}`);
    }
    return data;
  };
  return {
    async authorization(token, id) {
      const d = (await call(token, 'GET', `/oauth/authorizations/${encodeURIComponent(id)}`)) as {
        authorization_id?: string;
        redirect_url?: string;
        redirect_uri?: string;
        client?: RawClient;
        user?: { id?: string };
        scope?: unknown;
      };
      if (!d.authorization_id && d.redirect_url) return { pending: false, redirectUrl: d.redirect_url };
      if (!d.authorization_id || !d.client || !d.user?.id) throw new GatewayError(502, 'Supabase Auth sent an authorization without its client or user');
      if (!d.redirect_uri) throw new GatewayError(502, 'Supabase Auth sent an authorization without its redirect');
      return { pending: true, id: d.authorization_id, client: clientOf(d.client), redirectUri: d.redirect_uri, scope: textOrEmpty(d.scope, 'a readable scope'), userId: d.user.id };
    },
    async decide(token, id, action) {
      const d = (await call(token, 'POST', `/oauth/authorizations/${encodeURIComponent(id)}/consent`, { action })) as { redirect_url?: string };
      if (!d?.redirect_url) throw new GatewayError(502, 'Supabase Auth sent no redirect after consent');
      return { redirectUrl: d.redirect_url };
    },
    async grants(token) {
      const d = (await call(token, 'GET', '/user/oauth/grants')) as { client: RawClient; scopes?: unknown; granted_at?: unknown }[] | null;
      if (!Array.isArray(d)) throw new GatewayError(502, 'Supabase Auth sent no list of grants');
      return d.map((g) => {
        if (!Array.isArray(g.scopes) || typeof g.granted_at !== 'string') throw new GatewayError(502, 'Supabase Auth sent a grant without its scopes or date');
        return { client: clientOf(g.client), scopes: g.scopes as string[], grantedAt: g.granted_at };
      });
    },
    async revoke(token, clientId) {
      await call(token, 'DELETE', `/user/oauth/grants?client_id=${encodeURIComponent(clientId)}`);
    },
  };
}
