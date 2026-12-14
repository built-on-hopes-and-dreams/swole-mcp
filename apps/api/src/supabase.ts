import { createClient } from '@supabase/supabase-js';
import { env } from './env.js';

/**
 * Server-side client (secret key, bypasses RLS). Only for admin jobs and the agent command runner
 * (src/commands): that path checks the caller and their permissions first, names the user in every
 * query, and agents' own tokens can't write at all (ADR 0026). Never for the app's own requests.
 */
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
