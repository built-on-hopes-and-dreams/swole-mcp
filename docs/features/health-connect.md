# Health Connect and Apple Health

**Status:** done in code (branch claude/relational-schema); needs a native build and a real phone with a scale, watch or ring to verify
**Owner area:** mobile (native + JS), shared

## What
Profile → Health Connect (Apple Health on iPhone) links the phone's health store: weigh-ins, body fat and composition, sleep with stages and overnight vitals, daily steps and (only with cycle markers on) period days come in on every app open and in the background; food, water, manual weigh-ins and sleep can be written back, each off until turned on. Records outside the input rules are listed under Not imported with the reason.

## Where
- mobile: `src/features/health/` (`importer.ts` one importer over the `HealthStore` interface, `healthConnect.ts` + `hcMap.ts`, `healthKit.ts` + `hkMap.ts`, `writer.ts` write-back, `link.ts` per-user link state in engine drafts, `service.ts`, `ConsentNotice.tsx`), `app/(app)/(main)/profile/health.tsx`, `app/health-privacy.tsx` (rationale page) + `modules/health-intent` (Kotlin, HC's rationale intent), `features/background/` (expo-background-task run)
- shared: `commands/health.ts` (`import_health_records`, `give_consent`, `withdraw_consent`, `HEALTH_DATA_WRITES`), `health.ts` (record schemas, validation), `sources.ts` (preferred source), `consents.ts` (DPDP notices)

## Decisions
- One write path (ADR 0054): every record becomes the same command input a manual entry makes, under the writing app as a `data_sources` row, keyed by the platform record id.
- The link, change tokens, Not imported list, import runs and the write-back ledger live in the signed-in user's phone-only drafts: another account on the phone starts unlinked.
- Linking needs both DPDP consents: the health-data notice (also the Lifestyle tab's first use) and the store's own; without the health-data one the commands refuse and the importer reads nothing (ADR 0057).
- Heart rate is read only as one 5-minute aggregate per sleep window; lowest heart rate is always ours.
- Background: `expo-background-task`, asked for every 60 minutes (the OS decides), defined from the entry file `apps/mobile/index.ts` (a start with no screen loads no route); the foreground import on open is what makes last night show at once.

## Gotchas
- Native modules: react-native-health-connect 5.2 (+ its plugin, expo-build-properties), @kingstinct/react-native-healthkit + react-native-nitro-modules, expo-background-task, expo-task-manager. Any change needs a native rebuild.
- Play requires the Health apps declaration, the Data safety form and a live privacy policy (EXPO_PUBLIC_PRIVACY_POLICY_URL) plus a grievance contact (EXPO_PUBLIC_GRIEVANCE_CONTACT); the notice shows them once they are set (ADR 0092).
- react-native-health-connect 5.2 dropped zone offsets on write; `patches/react-native-health-connect+5.2.0.patch` (patch-package, root `postinstall`) makes Nutrition, Hydration, Weight and SleepSession writes read the offsets `toHc` sends (each row's own). 6.x reads them itself but needs React Native 0.89; drop the patch with that upgrade.
- Steps have no record id: a store's change read counts the touched days again in full (`recounted`); an app whose count of such a day this phone imported (its phone-only steps ledger, `link.ts`, kept for the recount window plus a day) is no longer there is named with the count this phone wrote (`{ kind: 'steps', day, gone: [{ origin, steps }] }`), and the row goes only while it still holds that count. A second phone on the same platform never loses its own apps' counts to this one's recount.
- Apple Health has no sleep session: a night is keyed by its in-bed sample, else its first stage. A rebuilt night (an earlier stage arrived, two runs joined, an in-bed sample came) lists its other sample ids as `replaced`, and the row under any of them that this phone holds is removed.
- Records whose origin is our own package are skipped, so write-back never comes back as an import.
- Tests: `features/health/health.test.ts` (fake store), `packages/shared/src/commands/health.test.ts`, `apps/api/src/commands/lifestyle-sql.test.ts`.
