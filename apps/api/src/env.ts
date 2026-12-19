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
  /** Public key: the consent page signs the user in with it. */
  supabasePublishableKey: process.env.SUPABASE_PUBLISHABLE_KEY ?? '',
  /**
   * Supabase's admin APIs only (Storage clean-up, Auth): never for data, which goes through
   * DATABASE_URL under RLS (build spec §4).
   */
  supabaseSecretKey: process.env.SUPABASE_SECRET_KEY ?? '',
  /** Accounts that may review reports (comma-separated user ids). Empty: nobody (ADR 0029). */
  adminUserIds: new Set<string>(String(process.env.ADMIN_USER_IDS ?? '').split(',').map((s: string) => s.trim()).filter(Boolean)),
  /** Optional: only if push security is turned on for the Expo project. */
  expoAccessToken: process.env.EXPO_ACCESS_TOKEN || undefined,
};
