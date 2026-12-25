# Profile + onboarding

**Status:** done, verified on the emulator 2026-12-13 (all 3 steps, picker, avatar upload, profile edit, unit switch, relaunch). Migration not yet on prod.
**Owner area:** mobile · api · shared · db

## What
New accounts are gated into a 3-step onboarding before the app opens:
1. **Basics**: photo (optional), display name, username (set once), email (from the sign-in).
2. **Units**: Metric, Imperial or Custom in one row, over a grid of every quantity with its unit (facts for the presets, pickable for Custom).
3. **Body**: the first height and weight (recorded as body measurements, ADR 0073), date of birth, sex.

Afterwards, Profile (avatar at the right of Home's greeting) is a grid of tiles: Account (display name, date of birth, sex; username and email with a lock), Units, Themes (a card per theme, drawn in it; the choice stays on the phone, ADR 0075) and the rest. Weight and height are in Body, Measurements ([body.md](body.md)).

## Where
- shared: `profile.ts` (schemas, `onboardingStep()`), `units.ts`, `metrics.ts` (ADR 0007)
- db: `supabase/migrations/*_profile_onboarding.sql`: columns, check constraints, `profiles_guard` trigger, `username_available()`, `avatars` bucket and policies
- api: `src/profile/routes.ts` (`GET /me`, `PATCH /me/profile`, `GET /usernames/:u`), `src/profile/store.ts`
- mobile: gate in `user/ProfileGate.tsx` (mounted by `app/(app)/_layout.tsx`; it hears only the profile row's state, and the stack re-renders only when onboarding flips); steps in `app/(app)/onboarding/`; `app/(app)/(main)/profile/` (hub `index` → `account`, `units`, each its own Save, `training`: what counts and timers (training-plan.md), and `data`: Your data, docs/features/your-data.md; kit `ui/TileGrid`, `ui/LockedField`, `ui/PageHeader`); sections in `features/profile/forms.tsx`; data in `features/profile/data.ts`
- UI kit reused by all of it: `ui/FieldFrame`, `Field`, `CellField` (a number: a value cell beside its name), `SelectField` + `ui/picker/PickerHost`, `QuantityField`, `DateField`, `Segmented`, `LockedField`, `TileGrid`, `Avatar`, `StepHeader`, `Screen`, `Masthead` (sign-in, onboarding and the profile gate only), `Section` and `FormGroup` (a part and its rows, ADR 0074), `TextButton`

## Decisions
- **Invariants live in Postgres** (username format, uniqueness and immutability; ranges; "onboarded ⇒ complete"; avatar path in your own folder; age ≥ 13). The API and app validate the same rules for UX, but the DB is the guard.
- **Onboarding step is derived** from saved data (`onboardingStep`), never stored. Killing the app mid-flow resumes at the right step.
- `onboarding/index` renders the current step itself (no `<Redirect>`), so a new account never sees an empty frame between sign-in and the first step.
- **Saves**: step 1 and Finish wait for the server (username uniqueness; final gate). Finish is one command with everything the Body step holds (`complete_onboarding`): all of it is saved or none, and the app opens only once the server has said yes (ADR 0062). It needs the internet. Everything else is optimistic. A later save the server refuses says so on the open screen (`features/sync/refusals.ts`).
- **Avatars**: Supabase Storage, public bucket `avatars`. Resized on device to 512 px JPEG and uploaded directly as the user to `<uid>/<uuid>.jpg`. A new path every time, so caches never go stale; the API deletes the previous file. Image transformations are Pro-only, so we don't use them. Provider (Google) picture is the fallback.
- **Birth date, not age**: age changes, the date doesn't.
- **Picker**: one `PickerHost` at the root. The app behind darkens (`ui/backdrop/Backdrop`, the same layer every overlay uses: lists, wheels, menus and drawers darken, reordering blurs, sheets do both; its strength is the theme's, ADR 0077). The panel opens over the field, the label is redrawn sharp, and Reanimated fades it.

## Gotchas
- `QuantityField` keeps the typed text as truth while editing. It emits `NaN` for an out-of-range sub-unit (5 ft 14 in) so the form can flag it. Key it by unit.
- Storage answers an RLS violation with **400**, not 403.
- Persisted query cache outlives app updates: changing a response shape must bump `API_CONTRACT_VERSION` (shared) — it is the persister `buster`.
- Compound parts cap their digits by range (inches → 2), so pasted junk can't fill the box.
- Typed routes: new route files need Metro running (it regenerates `.expo/types`) before `typecheck` sees them.
- Edit screens save optimistically and go back at once (ADR 0003); a failed save rolls back and the hub shows it via `useMutationState` on `profileMutationKey`.
