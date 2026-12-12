# 0001 — Monorepo and stack

**Date:** 2026-12-12 · **Status:** accepted

## Decision
- npm workspaces monorepo: `apps/mobile`, `apps/api`, `packages/shared`, `supabase/`.
- Mobile: React Native via Expo with development builds (not Expo Go) so we can ship custom native code as local Expo modules. Android is the primary target.
- API: Fastify 5, TypeScript, ESM.
- Data/Auth/Storage: Supabase (Postgres with RLS). Serverless work can go in Supabase Edge Functions.
- Shared package exposes TS source to Metro and tsx via export conditions; built `dist/` only for production API.

## Why
- Expo dev builds give RN + native modules without hand-maintaining `android/`.
- One shared package keeps API contracts typed end to end.
- npm workspaces: zero extra tooling (pnpm unavailable on the dev machine).
