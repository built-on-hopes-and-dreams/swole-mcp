# 0059 — Smoke test 2 (Dec 23): starter plans, the release manifest, dev's API wait, the root background; what the photo and blur errors are

**Date:** 2026-12-23 · **Status:** accepted (branch claude/relational-schema) · **Builds on:** 0023 (starters), 0058 (dev checks) · **Amends:** 0058's "/health within 60 s" · **Cause of 1 and 2:** found later the same day, 0060

The owner's second laptop smoke test (build 675cbeb, Windows, Pixel AVD, Android 15, fresh native
build) showed five problems and one more. Evidence: the screenshots in `screenshots/verify-1223`
and the laptop session's notes. What each was, what changed, what was proven here and what only the
laptop can settle.

## 1. Library: "null. null" twelve times, and no exercise photos
**What it is (proven from the installed sources).** The toast is React Native's LogBox (debug only),
not the app's notices (`ui/notice`): no formatter of ours prints it. Its text comes from
expo-modules-core's JS logger: `JSLoggerModule.kt` formats `"$message. ${cause.message}"`, and
`ViewDefinitionBuilder.handleFailureDuringViewCreation` passes `error.message.toString()` with
`cause = error` when an Expo view's constructor throws. The constructor is called by reflection
(`newInstance`), so what arrives is an `InvocationTargetException`, whose message is null: "null. null".
The Library's Exercises shelf draws twelve tiles (`EXERCISE_SHELF = 12`) and each holds one expo-image
view, the only Expo view on a tile: twelve `ExpoImageViewWrapper` views were never created, and an
`ErrorView` stood in each place. So the missing photos and the toast are one event, and not a
loading error: no request was made. The address is right (`features/exercises/images.ts`; the laptop's
curl of the same path answered 200), and cleartext is allowed in the debug build (the Expo template's
`src/debug/AndroidManifest.xml` sets `usesCleartextTraffic="true"`; Metro and Supabase auth over http
work in the same build).

**What threw is not known yet.** The constructor's only throwing steps are `appContext.throwingActivity`
(Expo's AppContext has no current Activity: `MissingActivity`, "The current activity is no longer
available") and `Glide.with(activity)` (an Activity already destroyed). The real exception is in
logcat (`ExpoModulesCore: Couldn't create view of type …ExpoImageViewWrapper` with its `Caused by`).
Not changed: a fix needs that line (see Laptop checks).

## 2. "Cannot set prop 'blurTargetId' on view ExpoBlurView" on the End workout and Sign out sheets
**Our use is the installed API.** expo-blur 58.0.6, JS and native the same version (the precompiled
AAR's sources equal `android/src`): content in a `BlurTargetView` (`ui/dialog/DialogHost.tsx`, the
whole app), the sheet's `BlurView` outside it with `blurTarget` (`ui/backdrop/Backdrop.tsx`), as the
SDK 58 docs say; iOS ignores `blurTarget`. Nothing to align. 58.0.7 changes only a crash with
intensity 0 (ours is 45).

**What throws (from the sources).** The prop's setter `setBlurTargetId` runs `configureBlurView`,
which throws `BlurViewConfigurationException` when `appContext.throwingActivity` has no Activity, or
when the target view can't be found (`findView` returned null). The toast shows only the first line;
the full message's `→ Caused by:` names which. Not changed: same as 1.

**One cause behind 1, 2 and the background colour, likely.** The image view, the blur setup and
`setBackgroundColorAsync` (below) all call `appContext.throwingActivity`, in three modules, and the
last one is known to have failed with exactly "activity no longer available". If the laptop's logcat
shows `MissingActivity` for 1 and 2 while the app is on screen, Expo's AppContext has lost the
Activity for the session (what follows a dev-client re-open by `am start -d swole://expo-development-client…`
is the first suspect), and that is what to fix, natively.

## 3. Android's "Display over other apps" screen after sign-out
**Dev-only tooling, not the app.** expo-dev-menu's key commands (`expo-dev-menu/android/src/debug/…/DevMenuFragment.kt`,
`onKeyUp`): with no text field taking text (`activity.isAcceptingText()` false), `KEYCODE_P` calls
`DevMenuDevToolsDelegate.togglePerformanceMonitor()`, which starts `Settings.ACTION_MANAGE_OVERLAY_PERMISSION`
when the app can't draw overlays (`requestOverlaysPermission`); R reloads and I opens the inspector.
The laptop typed by `adb shell input` on the sign-in screen, where a "p" before a field had focus does
this. React Native's own `DebugOverlayController.requestPermission` is reached only from the dev menu's
perf monitor item. Both live in debug source sets or the dev support manager, so a release build
can't start it. App behaviour is unchanged.

**What did change.** The release manifest asked for `SYSTEM_ALERT_WINDOW` anyway: the Expo template's
*main* manifest declares it (for those dev tools). `android.blockedPermissions` now removes it from
main; the template's `src/debug` manifest declares it again and outranks main in the manifest
merger, so the dev tools keep it in debug. Found on the way, and fixed: expo-image-picker's
`cameraPermission: false` blocks CAMERA for every library (`tools:node="remove"` over expo-camera's
own manifest; the prebuilt manifest had no CAMERA at all), so barcode and label scans, progress
photos and QR codes could never ask for the camera on Android. The option is gone; iOS keeps
expo-camera's text. `scripts/check/android-permissions.mjs` reads the manifest Expo's prebuild writes
(`expo config --type introspect`) and fails on either.

## 4. Start workout "No templates yet" while the Library shows Push and Pull
**The design (0023):** starters (Push, Pull, Legs) are not stored and are not templates; they show while
there are no templates, and become one only when opened and saved. A new account has no templates,
so "No templates yet" was true, and the Library tiles were misleading: drawn as templates, reading
"Not used yet". Each screen decided on its own from its own read (`templates.length === 0`).
**Now one value:** `features/templates/choices.ts` `templateChoices` and `hooks.ts` `useTemplateChoices`
(saved templates, or the starters) are read by Start workout, the Library shelf, Library > Templates
and the Routines shelf's "Save a template first". Start workout offers the starters (opening one makes
your copy in the editor, as in the Library); a starter tile reads "Starter plan · open it to make it
yours". Starters are made on first use, not at import; the bundled-catalogue lookup moved to
`exercises/bundled.ts` so plain data reads it without the library's hooks.

## 5. `npm run dev`: the API printed nothing, and dev stopped after 60 s
**Cause:** a fixed time. Reproduced here with no terminal (stdin closed, output to a file) through real
turbo: turbo starts the task and passes its output through in stream mode, and tsx watch needs no
terminal (it starts the server after watching one file; it reads stdin only for a Return-key rerun).
So nothing held the API back but time: on the laptop the API alone took 25 s cold, and beside a
Gradle build and Metro's first bundle it took longer than `API_START_MS` (60 s), so dev gave up with
ECONNREFUSED while tsx was still compiling. The old wait, run for an API that answers at 120 s, returns
"ECONNREFUSED" at 60 s.
**Now a signal:** dev waits for `/health` for as long as the API has not ended, and one process says
whether it has: the API's dev process (`scripts/dev/api-watcher.mjs`, run by `scripts/dev/api.mjs`),
the parent of tsx watch. It is the only writer of the state dev reads (`apps/api/.turbo/dev-api.json`,
tagged with dev's run id `SWOLE_DEV_RUN`, passed through turbo): `running`, `gone`, or `ended` with
which process ended and how. It knows exactly when tsx watch exits; and each server tsx watch starts
reports to it alone (`scripts/dev/server-state.mjs`, loaded with `--import`) that it is running and how
it ended, in a report file of that dev process's own (`apps/api/.turbo/dev-server-<id>.json`, a new id
each start, named in `SWOLE_DEV_SERVER_REPORT`, removed when tsx watch's output closes). The dev process
also checks, each 200 ms turn, that the reported server's pid is alive.
- A server that exits by itself (a crash, a taken port, a bad `.env`) is the end: tsx watch starts no
  other until a file is saved, so the dev process writes `ended` and dev stops at once.
- A server tsx watch replaces on a saved file is not: tsx watch kills it with SIGTERM and starts the
  next one only after it has exited (tsx 4.23 `cli.mjs`); tsx's preflight ends it on SIGTERM (and
  SIGINT) with exit code 128 + the signal's number, which the report records as `signal`. On Windows
  the kill is TerminateProcess and the server writes nothing; so does a server SIGTERMed before tsx's
  preflight has set its handler (it does so a moment after the start, once connected to tsx's pipe).
- A server gone without its exit handler (SIGKILL, an out-of-memory abort, a native crash, a Windows
  crash) used to leave its report at `running`, and dev waited in silence. Now its dead pid is seen on
  the next turn.
- While no server runs, whether replaced or gone, the state is `gone` (`server`, `reason: 'signal'` with
  the signal, or `reason: 'vanished'`). It is not an end: a restart looks exactly like this until the
  next server reports, however long that takes under load, so nothing ends on it and no time limit
  applies to a restart. Instead, once it has lasted 10 s (`GONE_NOTICE_MS`; the next server normally
  reports within a second, before any of the API's code is compiled) the dev process says, every 10 s,
  "the API server (pid X) is gone without a word (killed by force, out of memory, or a native crash) and
  no new one has started: save a file it imports to start it again, or press Ctrl+C to stop", and "a new
  API server (pid Y) is running" when one does. It says it in the API's output (turbo's API pane, or the
  plain lines without a terminal) and log, not from dev: while dev waits, its terminal belongs to turbo's
  UI. The same holds after the API has answered: dev's wait is over, but the dev process keeps saying it.
- tsx watch ending ends the API, after the server's last report is read: a server that ended by itself
  just before tsx watch did, within one turn, is blamed and stays the state dev reads.

The API itself exits only with its own code and handles neither signal (if it ever does, it must end
with 128 + the signal's number too). dev also stops at once if tsx watch exits, or if the dev process
is gone without a word (killed by force; it is never replaced, so no grace). The loud failure with the
API's own output stays. Also: tsx watch gets no stdin (it made it a second reader of the console beside
turbo's UI), and the API's log is written chunk by chunk (`writeSync`), so a stop by force loses none of
it; it is closed when tsx watch's output closes, not on its exit, since output still arrives after the
exit (tsx watch's last lines, a server or its child outliving it on the same pipes).
**tsx 4.23.16:** tsx watch 4.23.15 read only its server's exit code, so after a server killed by a
signal it waited for that server's exit again: a save printed "Restarting..." and started nothing, and
SIGINT/SIGTERM did not end tsx watch (only SIGKILL did). 4.23.16 keeps each server's state from its
`exit` event and does both; "save a file to start it again" above relies on it.
**Before (review H1, M2):** dev read the server's own state file and stopped on `exited`, so a file
saved during a cold start stopped dev with a false "the API server ended (exit code 143)"; on Windows
the new server had to report within a 5 s grace (`GONE_GRACE_MS`, now removed).
**Before (pre-push check of api-watcher, server-state, health):** H: a server gone without its exit
handler left dev waiting forever in silence. M: the log was closed on tsx watch's `exit`, and a later
chunk's `writeSync` threw EBADF (or wrote into a reused fd). L: the report file was one fixed path,
cleared at each start, so a server orphaned by an earlier run (its tsx watch killed by force) that
ended later wrote into this run's file and was read as this run's server ending; a tag in a shared file
would not do, since ignoring the orphan's report cannot bring back the one it overwrote. L: tsx watch's
end was published without reading the server's last report, so a server crash just before it was
blamed on tsx watch.
Not covered: a server alive that never listens (nothing on our start path waits on the network before
`listen`); turbo's API pane shows it. A dead server's pid reused by another process before the dev
process's next 200 ms turn reads as alive (pids are not reused that fast on Linux or macOS; Windows
reuses them sooner).

## 6. A rejected `setBackgroundColorAsync` after Back
`ThemeProvider` called it on mount with `void`, so a rejection went unhandled. After Back sent the app
to the launcher, React mounted again before the new Activity was resumed, and expo-system-ui
(`SystemUIModule.setBackgroundColor`, `appContext.throwingActivity`) rejected. `theme/rootBackground.ts`
sets the colour when the app is active (at once, else on its next turn to active) and reports a failure
with `console.warn` instead of dropping it.

## Tests (each fails on the old code)
- `templates/choices.render.test.tsx`: the choice, the hook live on a real engine, and every screen that offers templates reading it (the old screens fail).
- `scripts/check/android-permissions.test.mjs`: the real prebuilt manifest (the old app.json fails with both problems).
- `scripts/dev/health.test.mjs` (the wait: a two-minute cold start, the server ended, tsx ended, the dev process gone, another run's state), `scripts/dev/api-watcher.test.mjs` (the dev process's decision: `exited 143` then a new `running` for the same run reaches the new server, which d5fea4c's wait stopped on; a silent replacement, quick and 30 s long, gone and said but never an end; a real end at once; real tsx watch restarting a still-starting server on a save; server-state.mjs under real tsx) and `scripts/dev/api-dev.test.mjs` (real turbo with no terminal: up and seen; port taken: the exit seen at once, EADDRINUSE in the log).
- Pre-push check, in `scripts/dev/api-watcher.test.mjs`, each failing on the code before it: a server gone without a word reads as `gone` at once and is said every 10 s until a new one runs (the state stayed `running`, nothing said), and the state's shape; real tsx watch with its server SIGKILLed: `gone`, said in the API's output, and a save brings the next server to an answer (timed out before); output arriving after tsx watch's exit reaches the log (EBADF before); a server orphaned by an earlier run that ends later leaves this run `running` (`ended`, exit code 1, before); tsx watch's end after a server's crash in the same turn blames the server (tsx watch before); tsx watch after a signal death restarts on a save and ends on SIGTERM (no new server within 15 s on 4.23.15).
- `theme/rootBackground.test.ts`: nothing set before active, once after, a failure reported.
- 1 and 2: no test; the native cause isn't known (Laptop checks).

## Laptop checks (not run here: no Android SDK or emulator in this environment)
After a native rebuild (`npm run android:local -- --clean`):
1. Cold start from the launcher icon (`adb shell am force-stop com.swolemcp.app`, then tap the icon; don't re-open with `am start -d swole://expo-development-client…`). `adb logcat -c`, open Library, open Profile > Sign out, then
   `adb logcat -d -v time ExpoModulesCore:E ExpoImage:E ReactNativeJS:* AndroidRuntime:E *:S > smoke2-native.txt`.
   In it: the `Caused by:` under "Couldn't create view of type class expo.modules.image.ExpoImageViewWrapper", and the line after "→ Caused by:" in the blurTargetId message. Also tap the LogBox toast to see the full text.
2. Whether photos and blur work on a cold start but not after a dev-client re-open: repeat 1 after `adb shell am start -a android.intent.action.VIEW -d "swole://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8081"`.
3. `adb shell dumpsys activity activities | findstr /i swolemcp` (how many MainActivity records, any DevLauncherActivity).
4. Overlay: `adb shell dumpsys package com.swolemcp.app | findstr SYSTEM_ALERT_WINDOW` lists it for the debug build; for release, `cd apps\mobile\android && gradlew :app:processReleaseMainManifest` and `findstr SYSTEM_ALERT_WINDOW app\build\intermediates\merged_manifest\release\processReleaseMainManifest\AndroidManifest.xml` finds nothing. Camera: Lifestyle > scan a barcode asks for the camera.
5. Dev: `npm run dev` from a real terminal, and with output to a file while Gradle builds; dev prints "[dev] The API answered … after N s" (no terminal) and no 60 s stop. Save a file under `apps/api/src` before the API answers: tsx watch prints Restarting and dev keeps waiting. With dev up, find the API server's pid (the newest `node` under tsx watch: `Get-CimInstance Win32_Process -Filter "Name='node.exe'" | ? CommandLine -match 'server.ts' | select ProcessId`) and end it in Task Manager: within about 10 s the API's pane says the server is gone, every 10 s after; save a file under `apps/api/src` and it says a new server is running.
