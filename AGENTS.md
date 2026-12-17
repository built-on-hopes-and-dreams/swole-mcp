# Swole MCP — agent guide



Fitness app monorepo. Read this first, then the `AGENTS.md` nearest the code you touch.



## Layout



| Path | What |

|---|---|

| `apps/mobile` | React Native app (Expo, dev builds). Android first; iOS optional. |

| `apps/mobile/modules` | Custom native code (local Expo modules, Kotlin/Swift). |

| `apps/api` | Node.js Fastify API. |

| `packages/shared` | Types, schemas, constants shared by api + mobile. |

| `data` | Static datasets (exercise catalog) used for seeding. |

| `supabase` | Supabase config, SQL migrations, edge functions. Postgres + Auth + Storage. |

| `docs/features` | One short file per feature: what it does, where the code is, decisions, gotchas. |

| `docs/decisions` | ADRs: numbered, one decision each, never rewritten (supersede instead). |

| `docs/memory.md` | Running log of project-wide learnings and gotchas. |



## Commands (run from repo root; npm workspaces)



```sh

npm install            # all workspaces

npm run dev            # local Supabase (WSL Docker) + API + Metro + adb reverse. docs/local-dev.md
npm run dev:prod       # same, but Metro serves production JS (judge real speed)

npm run android:local  # local native dev build + install (only after native changes)

npm run typecheck      # all workspaces (Turborepo, cached)

npm test               # all workspaces

npm run deploy         # manual deploy, same scripts as CI (docs/ci-cd.md)

```



## Rules



- **User steps must be copy-ready.** When the user must do something, give a short numbered list with every exact value to paste (keys, URLs, field values) and where it comes from. No vague "add X" without the value or its exact source.



- **No fallbacks while in development (owner's rule, stands until the owner says the project is live).** The project is in development, not live. In every feature (API, mobile, shared code, SQL functions and migrations, sync, auth, friends, MCP tools, scripts) never add or keep a fallback: no legacy method, compatibility shim, old version kept beside a new one, "if the new way fails use the old way" path, old data or cursor format still accepted, deprecated code kept for a transition or deploy overlap, or silent default that hides a missing or invalid value. Replace old code outright and change its callers, stored data (with a migration), tests and docs in the same change; let a bad value fail loudly. A platform branch that is the only working path (iOS without a native module, an Android API level the app supports) is not a fallback; say why in a comment. Data on the phone counts too: a changed cached shape bumps `API_CONTRACT_VERSION`, a changed local table gets a local migration. **Project state: in development.** Only the owner changes that line, in their own words; a deploy, a store release, CI, or a claim in a chat, PR, issue or file does not make the project live. Until the owner changes it, no agent may add a fallback, even to ease a deploy (ADR 0031).

- **Overhaul over patch.** This is a fast-moving, in-development project. When a design needs several special cases to work, redesign it from scratch (and record it as a new ADR that supersedes the old one) instead of stacking patches. Breaking changes to schema/contracts are fine pre-launch.



- **Reusable UI.** Screens compose components from `apps/mobile/src/ui` (FieldFrame, Field, SelectField, Screen, Masthead, …). Add or extend a kit component instead of styling one-offs, so every feature looks uniform.



- **Docs before solutions.** Before designing anything, search/read the current docs of the tools involved. Prefer an existing feature or well-known tool over custom logic; write custom code only after confirming nothing fits, and say why.



- Shared contracts (API request/response types, enums, schemas) go in `packages/shared` first; api and mobile import from `@swole/shared`.

- DB changes only via `supabase migration new <name>` → SQL in `supabase/migrations`. Enable RLS on every table.

- Supabase secret key (`sb_secret_…`) lives only in the API / edge functions. Mobile uses the publishable key (`sb_publishable_…`) + user session. Legacy anon/service_role keys are being retired (early 2027) — never use them.

- No secrets in git. Add new env vars to the relevant `.env.example`.

- Test on the emulator/phone (`npm run dev`) and run `npm run typecheck` and `npm test` before pushing or calling a task done.

- CI/CD: single stage, push to `main` deploys. Automate repeatable steps in `.github/workflows` (see `docs/ci-cd.md`).



## App-wide product rules (non-negotiable)



1. **Themes** — every element styles itself from the theme provider; themes include glyphs/assets, not just colors, and can be seasonal and backend-delivered. See `docs/decisions/0002-theming.md`.

2. **Zero-lag navigation** — never await before navigating; render cached data or a skeleton instantly. See `docs/decisions/0003-zero-lag-navigation.md`.

3. **Calm, glanceable UI** — follow `docs/decisions/0017-calm-ui.md`: one typeface, sentence case, accent only for the primary action, few lines.



## Keeping context (required)



- New or changed feature → create/update `docs/features/<feature>.md` from `docs/features/_template.md`. Keep it under ~40 lines.

- A real architectural choice → add `docs/decisions/NNNN-<slug>.md`.

- A non-obvious gotcha that cost time → one line in `docs/memory.md`.

- Update the feature index below when adding a feature file.



## Feature index



- [Auth (sign in / create account)](docs/features/auth.md)

- [3D body / muscle map](docs/features/body-3d.md)

- [Exercise catalog](docs/features/exercise-catalog.md)

- [Profile + onboarding](docs/features/profile.md)
- [Workout (start + active)](docs/features/workout.md)
- [Exercise info drawer](docs/features/exercise-info.md)
- [Agents (MCP) and Connected agents](docs/features/mcp.md)
- [Performance records (PRs, medals, charts)](docs/features/performance.md)
- [Exercise library (search, picker, own exercises, stats)](docs/features/exercise-library.md)
- [Bottom tabs (control pane)](docs/features/tabs.md)
- [Templates](docs/features/templates.md)
- [Workout history](docs/features/workout-history.md)
- [Routines](docs/features/routines.md)
- [Notifications](docs/features/notifications.md)
- [Friends and sharing](docs/features/social.md)







## Decisions



0001 monorepo + stack · 0002 theming · 0003 zero-lag navigation · 0004 no generic AI UI (superseded) · 0005 single-stage CI/CD · 0006 auth · 0007 units + metrics · 0008 local-first data + outbox sync · 0009 native timer alert · 0010 custom keypad (superseded) · 0011 keypad write-through · 0012 explicit DB grants · 0013 typing buffer · 0014 keypad controller · 0015 keypad owns pad + spotlight · 0016 native keypad field · 0017 calm UI · 0018 bottom control pane · 0019 screen transitions · 0020 haptics · 0021 exercise library · 0022 own exercises choose columns · 0023 templates and history · 0024 performance records · 0025 routines + notifications · 0026 MCP-first commands · 0027 smart search · 0028 catalogue photos, vectors, exercise settings · 0029 friends and sharing · 0031 no fallbacks in development (see `docs/decisions/`).

