# 0116 — The app file holds only what a phone needs, opens its own links, and draws to the screen's edge

**Date:** 2026-12-31 · **Status:** accepted · **Changes:** 0111 (its "Later"), 0086 (the file it installs)

## Context
"chris is saying why is this 150mb, cant it be made below 100mb without removing functionality". Build 13 is 156.5 MB: 66.3 MB of native code for x86_64, which only emulators run, 58.6 MB for arm64, stored uncompressed, 11.2 MB of our JavaScript, 6.5 MB of Android code, 4.4 MB of food. The user: "yes we will do this along with this current fixes in 1 go. existing users will update from within the app using our existing update feature".

## Decision
- **arm64-v8a alone** (`buildArchs`). The emulator builds in CI name x86_64 themselves. A 32-bit phone could not run the app before either.
- **Native code is compressed in the file** (`useLegacyPackaging`), about 59 MB to 21 MB. Android unpacks it once, when it installs, and runs it from there, so a start costs the same. It takes more room installed than an uncompressed file would, and less than build 13. An update needs the download, Android's copy and the unpacked code at once: less than build 13 needed too.
- **Our JavaScript stays uncompressed.** Hermes maps it into memory from the file; compressed, every start would unpack it.
- **What has no user leaves:** Big Shoulders, `react-native-pager-view`, `react-native-tab-view`, `masked-view`.
- **An invite link opens the app** where it is installed (Android App Links): an intent filter with `autoVerify` for `/u/` on the API's address, and `/.well-known/assetlinks.json` there, which names the app and the certificate its builds are signed with. Without the app, or before Android has checked, the page of ADR 0111 opens as before.
- **No strip behind Android's three buttons.** Android draws a near-white or near-black one unless told not to (`isNavigationBarContrastEnforced`); the pages already run to the edge.
- **Android's memory sampler is off** (`gwpAsanMode`): on the x86_64 test phone about one start in a hundred ended in its walk over Hermes' own stack ([hermes#2225](https://github.com/meta/hermes/issues/2225)). Not seen on a real phone; the setting costs nothing there.

## Consequences
- A new site (`INVITE_SITE`) needs its host in the intent filter, so an app build.
- Build 13 goes on working and syncing; it gets no more small updates, and offers build 14 instead.
- **Build 14 went out at 74.9 MB, not the 52 MB planned:** `plugins/withOnDeviceModels` still wrote x86_64 into `gradle.properties`, over `buildArchs`, and no check looked at what the real build gets, since CI's emulator builds name their own. The plugin is gone and `scripts/check/android-size.test.mjs` reads what Expo writes for Gradle out of everything together. The next app build is the small one.
