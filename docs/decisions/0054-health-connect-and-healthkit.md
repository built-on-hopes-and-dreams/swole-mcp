# 0054 — Health Connect and HealthKit write through the same commands

**Date:** 2026-12-19 · **Status:** accepted (schema and commands in P2-A; importers in P2-D) · **Builds on:** 0047, 0048, 0049 · **Product contract:** lifestyle.md 2.8 "Health Connect importer", O-7 (HealthKit kept)

## Decision
- **One write path.** An importer turns each platform record into the input of the same shared command a manual entry uses (`log_weight`, `log_body_fat`, `log_sleep`, `log_cycle_marker`, step counts), run on the phone by the engine and pushed like any other change. No importer writes tables.
- **Where a fact came from** is a row of `app.data_sources` (kind `manual`, `agent`, `health_connect`, `healthkit`, `cloud`; the writing app's package name), id uuidv5(owner, kind, package). Imported rows carry `source_id` and the platform record id as `external_id`; a partial unique index (`*_import`) per table makes a second import of the same record a no-op.
- **Health Connect** (Android): `react-native-health-connect` 5.x with its Expo plugin and `expo-build-properties`; change tokens per record type, a 30-day full re-read when a token expires, heart rate only as one 5-minute aggregate per sleep window (the lowest bucket is stored); on every foreground and in the background through `expo-background-task`.
- **HealthKit** (iOS, O-7): an adapter behind the same importer interface (anchored queries per type, `HKSource` bundle id as the package name), feeding the same commands.
- **Per user:** the link (permissions granted, tokens, last read) lives in the per-user database; another account on the same phone starts unlinked.
- **Preferred source per kind** (`lifestyle_settings` source preferences): overlapping sleep (more than half) or weigh-ins within 5 minutes show the preferred source; nothing is merged (packages/shared/src/sources.ts).
- **Validation:** an imported record outside the command's input rules is not imported and is listed under "Not imported" with the reason, so one bad record never blocks a pull.
- **Writes back** (optional, per kind, off by default): our entries upserted by `clientRecordId` = our id; records whose origin is our own package are skipped on import.

## Why
Imports then get versions, undo, the change log and agents' view for free, and the database's checks apply to them exactly as to a typed entry.
