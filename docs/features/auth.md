# Auth (sign in / create account)

**Status:** in progress · **Owner area:** mobile, api, shared, db · ADRs 0006, 0072

## What
Users sign in or create an account with Google or email/password. A returning user lands in the app instantly. Only the sign-in server refusing to renew the session (or the user, or a deleted account) sends them back to sign-in; no network, a busy or waking server and an API 401 never do.

## Where
- shared: `packages/shared/src/auth.ts` (providers, credentials, API error shape); `/me` schema lives in `profile.ts`
- mobile: `src/auth/*` (client, `sessionStore` for where the session is kept, `verdict` for what ends it, `renewal` for renewing it at once on a new connection, OAuth, password), `src/api/request.ts` (401 → a new token, once), `src/user/UserScope.tsx` (per-user storage + query cache), `src/app/_layout.tsx` (guards), `src/app/sign-in.tsx`
- api: `src/auth/verify.ts` (JWKS; `KeysUnavailable` → 503, never 401), `src/auth/plugin.ts` (protected scope); `/me` is in `src/profile/routes.ts`
- db: `supabase/migrations/*_profiles.sql` (profile row created by a trigger, RLS)
- config: `supabase/config.toml` `[auth]` (redirect `swole://**`, email confirm off, Google, OAuth server for agents). Pushed by `npm run deploy:db`, which sets the hosted Site URL to `API_PUBLIC_URL` (agents' consent page, docs/features/mcp.md); the app always passes its own `swole://` redirect.

## Add a provider
1. Enable `[auth.external.<id>]` in `supabase/config.toml` (secrets via `env()` in `.env.deploy`).
2. Add `{ id, kind: 'oauth', label, glyph }` to `AUTH_METHODS`, plus a glyph in each theme.

## Decisions
- Browser OAuth + PKCE for every provider. See ADR 0006 for why not native SDKs.
- Logout keeps that user's local data in their own db file. It's never readable by another account.
- Email confirmation is off for now: the built-in mailer is limited to 2 emails/hour. To turn it on, set up custom SMTP and build an OTP screen.

## Gotchas
- The native window, root view and splash must use the theme canvas (`app.json` `backgroundColor` + splash plugin, `SystemUI.setBackgroundColorAsync` in ThemeProvider). Expo's default is white, which flashed as a blank screen between sign-in and the app. A test checks app.json against Volt's canvas; in another theme the splash stays black (ADR 0075).
- `INITIAL_SESSION` reports `null` when offline. Never sign out on it.
- `supabase.auth.getSession()` returns null with a retryable error when offline. `api()` treats that as offline, not as signed out.
- supabase-js remembers a failed renewal for 60 s and answers with it unasked; `auth/renewal.ts` drops that on a new connection (ADR 0072).
- The OAuth redirect `swole://auth/callback` is swallowed in `+native-intent.tsx`. Otherwise the router would try to open it as a screen.
- Google client = **Web application** type. Its redirect URI is the Supabase callback, not the app scheme.
- iOS font names in `theme/measures.ts`: `BigShoulders-Black` is read from the font file; `Barlow` and `JetBrainsMono-Medium` are unverified (Android first).
