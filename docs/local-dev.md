# Local development (Android)

Test every change on the emulator (or your phone) before pushing.

## One-time
1. `npx eas-cli login` (account in the **swole-mcp** Expo org).
2. Emulator: `Swole_Pixel` (Pixel 6, Android 15) already exists on this laptop. Start it:
   `& "$env:ANDROID_HOME\emulator\emulator.exe" -avd Swole_Pixel`
3. `cp apps/mobile/.env.example apps/mobile/.env` and `cp apps/api/.env.example apps/api/.env`.

## Native build (only when native code / native deps change)
Local Gradle is too slow on this network (docs/memory.md), so the dev client is built on EAS:
1. `npm run android:build-dev` — cloud build (`development` profile). Press **Y** when asked to install on the emulator.
2. Later / other device: `npm run android:install-dev` — installs the latest dev build on the running emulator or USB phone.

## Daily loop (JS changes)
1. Emulator running (or phone on USB with USB debugging).
2. `npm run dev` — starts API (:3000, watch) + Metro; runs `adb reverse` so `localhost` on the device reaches this PC.
3. Open **Swole** dev app on the device → connects to Metro. Edits hot-reload.
- Only one side: `npm run dev:api` / `npm run dev:mobile`.
- Phone over Wi-Fi: no `adb reverse`; set `EXPO_PUBLIC_API_BASE_URL=http://<PC LAN IP>:3000` in `apps/mobile/.env`.

## Before pushing
`npm run typecheck && npm test`
