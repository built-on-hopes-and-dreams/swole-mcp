export const env = {
  port: Number(process.env.PORT ?? 3000),
  host: process.env.HOST ?? '0.0.0.0',
  supabaseUrl: process.env.SUPABASE_URL ?? '',
  /** Public key; per-request clients use it + the caller's JWT so Postgres RLS applies. */
  supabasePublishableKey: process.env.SUPABASE_PUBLISHABLE_KEY ?? '',
  /** Bypasses RLS. Only for admin jobs (seeding), never for user requests. */
  supabaseSecretKey: process.env.SUPABASE_SECRET_KEY ?? '',
};
