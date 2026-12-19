export const env = {
  port: Number(process.env.PORT ?? 3000),
  host: process.env.HOST ?? '0.0.0.0',
  /**
   * Where agents and browsers reach this API (no trailing slash). The MCP endpoint, its sign-in
   * metadata and the consent page are built from it. Render sets RENDER_EXTERNAL_URL itself.
   */
  publicUrl: (process.env.PUBLIC_URL ?? process.env.RENDER_EXTERNAL_URL ?? `http://localhost:${process.env.PORT ?? 3000}`).replace(/\/+$/, ''),
  /**
   * The API's own database login (role swole_api, no BYPASSRLS) through the Supabase pooler in
   * transaction mode: every data query runs through it, under RLS (ADR 0048).
   */
  databaseUrl: process.env.DATABASE_URL ?? '',
  supabaseUrl: process.env.SUPABASE_URL ?? '',
  /** Public key; per-request clients use it + the caller's JWT so Postgres RLS applies. */
  supabasePublishableKey: process.env.SUPABASE_PUBLISHABLE_KEY ?? '',
  /**
   * Bypasses RLS. For admin jobs (seeding) and for agent commands, which the API checks itself
   * before it writes (docs/decisions/0026-mcp-first-commands.md).
   */
  supabaseSecretKey: process.env.SUPABASE_SECRET_KEY ?? '',
  /** Accounts that may review reports (comma-separated user ids). Empty: nobody (ADR 0029). */
  adminUserIds: new Set((process.env.ADMIN_USER_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean)),
  /** Optional: only if push security is turned on for the Expo project. */
  expoAccessToken: process.env.EXPO_ACCESS_TOKEN || undefined,
};
