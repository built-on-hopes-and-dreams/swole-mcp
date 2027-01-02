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



- **Screens name things, they don't explain themselves** (ADR 0073). No rule, limit or how-it-works line under a control: that goes behind the ⓘ (`about`). What can't be changed is a `LockedField`, never a disabled input. Menus are `TileGrid` tiles, an icon and a title.
- **Every screen is right at every setting of the phone.** Screen zoom, text size and bold text change a phone's width in dp and its words' size: size things from the room there is and the text scale, never for one phone, and never by switching the text's scaling off for words people read. A row of equal columns is `ui/Columns`, a card's figures are `StatStrip`, a text size is one of the theme's `type` names, a button in a field is `BoxInput`'s. A new screen goes in the list in `scripts/device/sizes.mjs`, which fails on words cut, crowded or on each other, on a button or icon off its middle, and on an empty stretch at a page's end.
- **Look at it before calling it ready.** Look at each changed screen full size as on a phone 384 dp wide, then at the smallest and largest settings, and go through a film of anything that moves frame by frame (`scripts/device/record.mjs`). Then have someone who sees only the pictures, not the code, look for faults.
- **Say what is new.** Every app change adds an entry at the top of `apps/mobile/src/features/updates/whatsNew.json` (id one higher): what the user will notice, in plain words, never the request or how it was built. CI fails without it (ADR 0085).
- **Reusable UI.** Screens compose components from `apps/mobile/src/ui` (Screen, Section, FormGroup, Card, NavRow, FieldFrame and its fields, CellField for numbers, …). A screen says what is on it; surfaces, corners, shadows, lines between rows, outlines and type come from the kit and the theme only (ADR 0074, checked by `ui/look.test.ts`). Rounded inside rounded shares one corner center: take the numbers from `ui/nest.ts`, never by hand. Need something new: add or extend a kit part, never style a one-off. What stands in two places becomes one part both use: `scripts/check/copies.mjs` fails on a copy (ADR 0095).



- **Docs before solutions.** Before designing anything, search/read the current docs of the tools involved. Prefer an existing feature or well-known tool over custom logic; write custom code only after confirming nothing fits, and say why.



- Shared contracts (API request/response types, enums, schemas) go in `packages/shared` first; api and mobile import from `@swole/shared`.

- DB changes only via `supabase migration new <name>` → SQL in `supabase/migrations`. Enable RLS on every table.

- Supabase secret key (`sb_secret_…`) lives only in the API / edge functions. Mobile uses the publishable key (`sb_publishable_…`) + user session. Legacy anon/service_role keys are being retired (early 2027) — never use them.

- No secrets in git. Add new env vars to the relevant `.env.example`.

- Test on the emulator/phone (`npm run dev`) and run `npm run typecheck` and `npm test` before pushing or calling a task done.

- CI/CD: single stage, push to `main` deploys. Automate repeatable steps in `.github/workflows` (see `docs/ci-cd.md`).



## App-wide product rules (non-negotiable)



1. **Themes** — every element styles itself from the theme provider; themes include glyphs/assets, not just colors, and can be seasonal and backend-delivered. See `docs/decisions/0002-theming.md`. Themes are written as a `ThemeSource` and built with `defineTheme`, which mixes the accent into lines and outlines (`docs/decisions/0038-accent-tinted-lines.md`).

2. **Zero-lag navigation** — never await before navigating; render cached data or a skeleton instantly. See `docs/decisions/0003-zero-lag-navigation.md`.

3. **Bold, high-energy UI** — follow `docs/decisions/0032-bold-high-energy-ui.md`: volt accent for action, live state, selection and data; gradient and glow from `ui/energy.ts`; the condensed face for numbers only and no caps (ADR 0074); layouts stay glanceable. Screen grid, hairlines and stat cells: `docs/decisions/0033-screen-grid-and-summary-band.md`. Active workout scoreboard, progress rail and stat icons: `docs/decisions/0034-workout-scoreboard-and-stat-icons.md`, toned down in `docs/decisions/0036-scoreboard-toned-down.md`; header from `0035-calm-top-panel.md`.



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
- [Progression rules, supersets, timers, what counts](docs/features/training-plan.md)
- [Exercise info drawer](docs/features/exercise-info.md)
- [Agents (MCP) and Connected agents](docs/features/mcp.md)
- [Performance records (PRs, medals, charts)](docs/features/performance.md)
- [Exercise library (search, picker, own exercises, stats)](docs/features/exercise-library.md)
- [Bottom tabs (the pill)](docs/features/tabs.md)
- [Templates](docs/features/templates.md)
- [Workout history](docs/features/workout-history.md)
- [Routines](docs/features/routines.md)
- [Notifications](docs/features/notifications.md)
- [Friends and sharing](docs/features/social.md)
- [Sync and live updates](docs/features/sync.md)
- [Your data (export, account deletion)](docs/features/your-data.md)
- [Diet (food, water, targets)](docs/features/diet.md)
- [Body (weight, measurements, body fat, cycle, photos)](docs/features/body.md)
- [Sleep](docs/features/sleep.md)
- [Health Connect and Apple Health](docs/features/health-connect.md)
- [App updates](docs/features/app-updates.md)
- [Import from SwoleGPT](docs/features/swolegpt-import.md)







## Decisions



0001 monorepo + stack · 0002 theming · 0003 zero-lag navigation · 0004 no generic AI UI (superseded) · 0005 single-stage CI/CD · 0006 auth · 0007 units + metrics · 0008 local-first data + outbox sync · 0009 native timer alert · 0010 custom keypad (superseded) · 0011 keypad write-through · 0012 explicit DB grants · 0013 typing buffer · 0014 keypad controller · 0015 keypad owns pad + spotlight · 0016 native keypad field · 0017 calm UI (superseded) · 0018 bottom control pane · 0019 screen transitions · 0020 haptics · 0021 exercise library · 0022 own exercises choose columns · 0023 templates and history · 0024 performance records · 0025 routines + notifications · 0026 MCP-first commands · 0027 smart search · 0028 catalogue photos, vectors, exercise settings · 0029 friends and sharing · 0030 instant sync + live editors · 0031 no fallbacks while in development · 0032 bold, high-energy UI · 0033 screen grid + summary band · 0034 workout scoreboard + stat icons · 0035 calm top panel (summary superseded) · 0036 scoreboard toned down · 0037 timer button transitions · 0038 accent-tinted lines · 0039 set-type colours, set button, hold menu, sheets, pad, audience · 0040 design audit, page titles, Library shelves, grouped muscles, recap scoreboard · 0041 Home training calendar + swipe between tabs · 0042 Back as a text button, green done sets, tab skeletons, sliding tab spotlight · 0043 tabs on Expo Router's swipeable tabs · 0044 tab titles over preloaded skeletons · 0045 shelves inside swiped tabs, card panels, history in Progress, feed covers, profile navigation, one small radio · 0046 workout screen render load · 0047 relational model + table registry · 0048 commands are the only write path · 0049 change-log sync + shadow overlay · 0050 privacy truth table · 0051 device-wide catalogue · 0052 lifestyle units · 0053 food catalogue and pack · 0054 Health Connect and HealthKit · 0055 diet screens · 0056 body, sleep and photo screens · 0057 health stores, background work, Progress, reminders, consent and export · 0058 one owner of each user's data, SDK levels, dev checks · 0059 smoke test 2: starter plans, release manifest, dev's API wait, root background · 0060 the Activity on screen stays linked · 0061 every deploy is a merge to main, the old tables set aside · 0062 the database decides, agents read what is stored · 0063 times and days are picked · 0064 tabs open by their buttons · 0065 no text cut off, no field covered, the workout header in two rows · 0066 an exercise's pages turn with a swipe · 0067 the 3D body, and Home over 7, 14 or 30 days · 0068 what counts, and each side of the body · 0069 progression rules on the exercise · 0070 supersets · 0071 timers that speak, sets done by time · 0072 only the sign-in server ends a sign-in · 0073 one table of body measurements, screens that only name things · 0074 one calm look from shared parts · 0075 themes chosen on the phone · 0076 Network's search, heart and board, posts led by their name · 0077 quieter running workout, lighter backdrops · 0078 Orchid and Ronin themes (see `docs/decisions/`). · 0079 an update carries the phone's rows over · 0080 a drawer removes its own route · 0081 a save saves or says why · 0082 set rows are raised glass · 0083 effort per muscle on the exercise form · 0084 set rows are slim, their touch areas not · 0085 updates inside the app · 0086 a new build installs from inside the app · 0087 the move to the next exercise waits · 0088 photos and videos of a workout · 0089 an update changes the phone's file in place · 0090 switches for on or off, checkboxes for lists · 0091 inputs are sunk, measurements pictured on the body · 0092 a consent screen says what is kept and what for · 0093 Progress is training, each Lifestyle subject keeps its own trends · 0094 nutrients in one component, groups that fold · 0095 everything is written once · 0096 lines are smooth curves that show only what was logged · 0097 the SwoleGPT import is proved by its input · 0098 a workout is looked at before it starts, plans are on a calendar, nothing is made up · 0099 Obsidian and Atlas, a page can have a ground · 0100 the SwoleGPT import signs in, is looked at, and is saved or undone whole · 0101 a form never lists every template: the week is what stands there · 0102 numbers are as big as their place, nothing leaves its card · 0103 the app says what a person can act on; rows say what they are, dates read one way · 0104 what stands over a page is solid: buttons float, words go in a dock · 0105 what friends do is told at once, and what a push came to is read · 0106 the tabs are a floating pill that goes with the page · 0107 the dashboard's numbers turn to a middle line, roll, on a card in the theme's colours · 0108 a held cheer says who, comments are one box, a post's medals stand where they were earned · 0109 every lifestyle setting is on the page of what it is about · 0110 a routine says how far it is · 0111 an invite is a web page on our address, kept in one setting · 0117 the server says who may import from SwoleGPT · 0118 search reads what was meant, with a small network of our own · 0119 Riptide and Matcha · 0120 hip flexors and neck · 0121 Describe reads what was said, and knows what one of each food weighs · 0122 the SwoleGPT import, open to everyone

