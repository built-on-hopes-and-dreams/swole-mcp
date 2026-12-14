export const env = {
  port: Number(process.env.PORT ?? 3000),
  host: process.env.HOST ?? '0.0.0.0',
  /**
   * Where agents and browsers reach this API (no trailing slash). The MCP endpoint, its sign-in
   * metadata and the consent page are built from it. Render sets RENDER_EXTERNAL_URL itself.
   */
  publicUrl: (process.env.PUBLIC_URL ?? process.env.RENDER_EXTERNAL_URL ?? `http://localhost:${process.env.PORT ?? 3000}`).replace(/\/+$/, ''),
  supabaseUrl: process.env.SUPABASE_URL ?? '',
  /** Public key; per-request clients use it + the caller's JWT so Postgres RLS applies. */
  supabasePublishableKey: process.env.SUPABASE_PUBLISHABLE_KEY ?? '',
  /**
   * Bypasses RLS. For admin jobs (seeding) and for agent commands, which the API checks itself
   * before it writes (docs/decisions/0026-mcp-first-commands.md).
   */
  supabaseSecretKey: process.env.SUPABASE_SECRET_KEY ?? '',
};
