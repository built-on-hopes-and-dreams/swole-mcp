# 0085 — Updates show, download and apply inside the app; only a server that says no holds anyone

**Date:** 2026-12-27 · **Status:** accepted · **Changes:** 0049 (what a protocol mismatch does)

## Context
"If there is any OTA, it should clearly and explicitly fetch the update and apply it in the current app" (the user). expo-updates looked for an update only when Android started a new
process and used it at the start after that; a running workout keeps the process alive, so an update could wait for days unseen. A new Android build was a page on expo.dev that nothing in the app
named. An app the server had moved on from stopped syncing with one line under the calendar.

What others do: Expo's guide checks on coming to the front or on a timer, asks, then `reloadAsync`. Google Play has two flows: flexible (download while the app is used, then a Restart
button) and immediate (a full screen, for what the app can't work without). Forced minimum versions (Clerk, Play) are the server's to say, and let people in when the check itself fails. Self-updating desktop and
Android apps read one static file beside the newest release (Tauri's and Electron's `latest`), often on GitHub Releases.

## Decision
- **Two kinds.** An update of the app's code (over the air) is found and downloaded at the start, on coming to the front (15 minutes apart), back online, and while the app stays open; a bar over the tabs shows the
  download, then **Restart**. A new Android build comes from `latest.json` on this repo's newest GitHub release: the bar and App updates show what is new and its download.
- **A workout is never interrupted.** While one runs there is no bar, no hold and no restart; the button reads "After this workout".
- **`SYNC_PROTOCOL` is the one number for "can these work together".** Every call names it (`Swole-Protocol`). An older app gets 426, a newer one 503 (the server is about to be updated). Deleting the account works from any version.
- **The app is held at "Update Swole" only when all of these are true**: the server answered 426, an update that can help is there to get (a downloaded one, one on its way, or a build that speaks a newer protocol),
  the phone can get it, and no workout runs. Asleep, slow, broken or out of reach is never "too old". Between a server's release and its app's, the app goes on without syncing and looks every minute.
- **Nothing is lost by a restart or a hold**: every change is on the phone before it is sent (ADR 0048), and the queue goes when the protocols match again.
- **The news is written with the change** (`features/updates/whatsNew.json`), and CI fails an app change that adds none. The app shows entries it doesn't have yet, by id.
- **Releases are automatic.** A merge publishes the update, or starts the build; `app-build.yml` follows the build and puts its file, its checksum and the news on the Releases page. A build found while the app is closed is told once in a notification.

## Rejected
- **Applying a downloaded update by itself** when the app comes to the front: Expo calls it experimental, and it drops whatever screen was open.
- **Expo's own link for a build's file**: this repo can't vouch for how long Expo keeps it, and a held app whose link has died has no way out.
- **A table and an endpoint for releases**: the server sleeps, and a phone it is too new for is the one that needs the answer.
- **News in the update's manifest** (`extra` in app.json): it is part of the native fingerprint, so each entry would start a new build.

## Consequences
- The repo has to stay public for phones to reach the Releases page. Made private, builds are no longer offered; code updates go on.
- A protocol raised in the same merge as a native change leaves phones without sync until the build is done.
