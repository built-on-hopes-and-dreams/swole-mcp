# 0031 — No fallbacks while in development

**Date:** 2026-12-17 · **Status:** accepted (owner's rule) · Supersedes the leniency parts of 0007, 0016, 0020, 0028 named below

## Decision
- The project is in development, not live. Until the owner says it is live, no feature keeps or adds a fallback: no legacy method, compatibility shim, old version beside a new one, "if the new way fails use the old way", old data or cursor format still accepted, deprecated code kept for a transition or deploy overlap, or silent default that hides a missing or invalid value. Old code is replaced outright; callers, stored data (by migration), tests and docs change in the same commit; a bad value fails loudly. The rule is in the root `AGENTS.md` and pointed to from each folder's `AGENTS.md`.
- A platform branch that is the only working path is not a fallback (iOS without a native module yet; an Android API level the app supports, minSdk 26). It says so in a comment.

## What changed with it (branch claude/no-fallbacks)
- Muscles: the 17 legacy gym-region slugs (`legacyGymSlug`, `LEGACY_GYM_SLUGS`, `isLegacyGymSlug`, `leavesOfLegacyGymSlug`) are gone. A muscle share is a leaf or a group id; `muscleSlugLabel` throws on anything else.
- Unit preferences (0007): with `system: 'custom'`, `custom` names a unit for every quantity; `resolveUnits` no longer fills a missing one with metric. Migration `20261217120000_custom_units_complete.sql` fills stored profiles. A new quantity needs the same kind of migration.
- Exercise settings (0028): a saved unit must be one its column offers (`exercisePrefSchema` checks it on every parse, sync push included). `newUnitProblem` is gone. `usableUnits` only picks the units of the columns asked for. Removing a column from your own exercise removes its saved unit in the same change (phone and `update_exercise`); migration `20261217120100_prefs_drop_units_of_removed_columns.sql` cleans rows saved before.
- Unknown muscle ids: `leavesOfShareSlug` and `muscleSlugLabel` throw; the MCP muscle filter checks `isMuscleShareSlug`.
- Android code below minSdk 26 is gone (it never ran). A bad notification accent colour throws instead of turning into the system colour. The bundled meaning-search vectors must parse, or the app throws.
- Agents' sign-in (Supabase OAuth gateway): reads Supabase Auth's one documented client shape and requires its fields; a missing redirect, scope or grant field is a 502, not an empty string.
- Native modules (0016, workout alert, workout session): required on Android (`requireNativeModule`; a build without them fails at launch), null on iOS by `Platform.OS`, not "null when missing".
- Haptics (0020): no try/catch for builds without expo-haptics. The per-constant Android API branch stays (platform, minSdk 26).
- Query cache: no `select` that re-checks a restored cache; the persister `buster` (`API_CONTRACT_VERSION`) is the one rule, so bump it on every response-shape change.
- API: stored privacy settings and unit preferences parse strictly (no default, no null on a bad value). The server refuses to start without `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` and `PUBLIC_URL` (`requireEnv`), instead of running with those routes failing. `PUBLIC_URL` is the one source (no `RENDER_EXTERNAL_URL` stand-in); in prod it is set in the Render Dashboard.
- `deviceTimeZone` no longer turns a missing zone into UTC. Scripts read `ANDROID_HOME` only (the deprecated `ANDROID_SDK_ROOT` alias is gone).

## Consequences
- Changing a stored shape needs a migration of the stored rows in the same change; old rows are never skipped or defaulted.
- Render must have `SUPABASE_SECRET_KEY` and `PUBLIC_URL` set, or the API does not start.
- On the phone, a change to cached or stored shapes bumps `API_CONTRACT_VERSION` (now 3) or migrates the local database; old data is never read leniently.
