# @swole/api

Fastify (v5, ESM, TypeScript). Talks to Supabase with the secret key (`SUPABASE_SECRET_KEY`, bypasses RLS).

- No fallbacks while in development: no legacy method, shim, old version kept beside a new one, old data format still accepted or silent default. Replace and migrate outright. Full rule in the root `AGENTS.md` (Rules); only the owner lifts it, by saying the project is live.
- `src/app.ts` builds the app (used by tests); `src/server.ts` starts it.
- One Fastify plugin per feature in `src/routes/<feature>.ts`, test next to it as `<feature>.test.ts` (node:test + `app.inject`).
- Request/response types come from `@swole/shared` — add them there first.
- Env vars: read only through `src/env.ts`; document new ones in `.env.example`.
- Relative imports use the `.js` suffix.
