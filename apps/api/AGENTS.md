# @swole/api

Fastify (v5, ESM, TypeScript). Every data query goes to Postgres through postgres.js as the role `swole_api` on `DATABASE_URL`, under RLS, inside a unit of work opened by `sync.begin` (`src/db/unit.ts`). Writes are commands run by `src/commands/runner.ts` against `PgTx` and the generic writer (`src/db/`). The secret key (`SUPABASE_SECRET_KEY`) is only for Supabase's admin APIs (Storage clean-up, Auth).

- Tests that need Postgres use the harness (`src/db/pg-harness.ts`, `src/db/test-kit.ts`): the real baseline, the API's role, and skip without Postgres binaries.

- No fallbacks while in development: no legacy method, shim, old version kept beside a new one, old data format still accepted or silent default. Replace and migrate outright. Full rule in the root `AGENTS.md` (Rules); only the owner lifts it, by saying the project is live.
- `src/app.ts` builds the app (used by tests); `src/server.ts` starts it.
- One Fastify plugin per feature in `src/routes/<feature>.ts`, test next to it as `<feature>.test.ts` (node:test + `app.inject`).
- Request/response types come from `@swole/shared` — add them there first.
- Env vars: read only through `src/env.ts`; document new ones in `.env.example`.
- Relative imports use the `.js` suffix.
