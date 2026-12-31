import { requireSwoleGpt } from './swolegpt/allowed.js';

export const env = {
  /** Local default 3000; a set value must be a port number (`requireEnv`). */
  port: Number(process.env.PORT ?? 3000),
  host: process.env.HOST ?? '0.0.0.0',
  /**
   * Where agents and browsers reach this API (no trailing slash). The MCP endpoint, its sign-in
   * metadata and the consent page are built from it. One source: PUBLIC_URL (.env locally, set on
   * Render by the pipeline in prod). Required (`requireEnv`).
   */
  publicUrl: (process.env.PUBLIC_URL ?? '').replace(/\/+$/, ''),
  /**
   * The API's own database login (role swole_api, no BYPASSRLS) through the Supabase pooler in
   * transaction mode: every data query runs through it, under RLS (ADR 0048). Required (`requireEnv`).
   */
  databaseUrl: process.env.DATABASE_URL ?? '',
  supabaseUrl: process.env.SUPABASE_URL ?? '',
  /** Public key: the consent page signs the user in with it. */
  supabasePublishableKey: process.env.SUPABASE_PUBLISHABLE_KEY ?? '',
  /**
   * Supabase's admin APIs only (Storage clean-up, Auth): never for data, which goes through
   * DATABASE_URL under RLS (build spec §4).
   */
  supabaseSecretKey: process.env.SUPABASE_SECRET_KEY ?? '',
  /** Accounts that may review reports (comma-separated user ids). Empty: nobody (ADR 0029). */
  adminUserIds: new Set<string>(String(process.env.ADMIN_USER_IDS ?? '').split(',').map((s: string) => s.trim()).filter(Boolean)),
  /** SwoleGPT's API (no trailing slash), to bring accounts over from. Unset: that is closed for everybody. */
  swoleGptUrl: (process.env.SWOLEGPT_URL ?? '').replace(/\/+$/, ''),
  /** Who may bring one over, as it was given: swolegpt/allowed.ts reads it (ADR 0117). Unset: nobody. */
  swoleGptAllowed: process.env.SWOLEGPT_ALLOWED ?? '',
  /** What the newest Android build is (`latest.json`, ADR 0085): an invite's page sends people to its file. Required (`requireEnv`). */
  releaseUrl: process.env.RELEASE_URL ?? '',
  /** Optional: only if push security is turned on for the Expo project. */
  expoAccessToken: process.env.EXPO_ACCESS_TOKEN || undefined,
};

/**
 * The server refuses to start without these (no degraded mode, AGENTS.md "No fallbacks"). Tests
 * build the app with their own values and never call this.
 */
export function requireEnv(): void {
  const missing = [
    ['SUPABASE_URL', env.supabaseUrl],
    ['SUPABASE_PUBLISHABLE_KEY', env.supabasePublishableKey],
    ['SUPABASE_SECRET_KEY', env.supabaseSecretKey],
    ['PUBLIC_URL', env.publicUrl],
    ['DATABASE_URL', env.databaseUrl],
    ['RELEASE_URL', env.releaseUrl],
  ]
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (!Number.isInteger(env.port) || env.port <= 0) throw new Error(`PORT must be a port number (got "${process.env.PORT}")`);
  if (missing.length) throw new Error(`Missing environment: ${missing.join(', ')}. Local: see apps/api/.env.example; the secret is printed by \`npm run db:status\` as "Secret".`);
  requireSwoleGpt(env.swoleGptAllowed, env.swoleGptUrl);
}
