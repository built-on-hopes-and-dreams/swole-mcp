import { createClient } from '@supabase/supabase-js';
import { env } from './env.js';

/** Server-side client (secret key, bypasses RLS). Admin jobs only — never for user requests. */
export const supabaseAdmin = () => createClient(env.supabaseUrl, env.supabaseSecretKey);

/**
 * Client acting as the calling user: every query runs under Postgres RLS with their JWT.
 * Pattern: https://supabase.com/docs/guides/auth/server-side (pass the user's access token).
 */
export const supabaseAsUser = (accessToken: string) =>
  createClient(env.supabaseUrl, env.supabasePublishableKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
