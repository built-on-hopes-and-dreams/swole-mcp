# App updates

**Status:** done (branch claude/relational-schema); installing a build inside the app: branch claude/app-installer, needs a new build
**Owner area:** mobile, api, deploy

## What
The app finds its own updates, downloads them, and restarts into them with one tap; it offers a new Android build with what is new. Profile → App updates shows the version, looks on demand, and lists what each update brought.
An app the server is too new for is held at "Update Swole" once an update can be had (ADR 0085).

## Where
- mobile `apps/mobile/src/features/updates/`: `updater.ts` (what is known; `offerOf`, `heldBy`, `barOf` decide; RN-free, tested), `phone.ts` (expo-updates, the release, when to look; `UpdatesHost`),
  `UpdateBar.tsx` (over the tabs), `UpdateGate.tsx` (the hold, in the root layout), `UpdateOffer.tsx` (the button, the news), `away.ts` (the background task), `whatsNew.json`; `app/(app)/(main)/profile/updates.tsx`
- api: `apps/api/src/auth/protocol.ts` (426 and 503)
- shared: `release.ts` (`latest.json`, the header, the codes), `sync.ts` (`SYNC_PROTOCOL`)
- release: `scripts/deploy/release.mjs` (run by `app-build.yml`), `scripts/check/whats-new.mjs` (CI)
- phone check: round `updates` (`scripts/device/updates.mjs`, `releases.mjs`, `next-versions.sh`)

## Decisions
- One bar at a time: the workout's bar wins, and the update's shows on the tabs only, where nothing typed can be lost to a restart.
- `EXPO_PUBLIC_RELEASE_URL` is where the app looks for builds; the deploy sets it, the phone check points it at itself.

## Gotchas
- Every app change adds an entry at the top of `whatsNew.json`, id one higher: what the user will notice, in their words, never what was asked for or how it is built. When they won't notice: "Fixes and small improvements".
- Raise `SYNC_PROTOCOL` when an app from before can't work with the new server, and only then: it stops those apps' sync at once. Both sides deploy in one merge.
- `app.json`'s `extra` is in the native fingerprint; anything that changes with each update must stay out of it.
- expo-updates does nothing in a development build.
