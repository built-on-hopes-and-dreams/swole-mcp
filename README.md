# Swole MCP

Fitness app: React Native (Android) + Fastify API + Supabase.

## Setup

1. Node 22+, Docker (for local Supabase), JDK 17 + Android SDK (for the app).
2. `npm install`
3. `cp apps/api/.env.example apps/api/.env` and fill in values from `npx supabase status`.
4. `npm run db:start`, `npm run dev:api`, `npm run android`.

See [AGENTS.md](AGENTS.md) for layout, commands and conventions.
