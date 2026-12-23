# Local development (Android)

Test every change on the emulator (or your phone) before pushing. Local dev **never** touches production: the app and API use the local Supabase stack.

## Daily loop
1. Start the emulator: `& "$env:ANDROID_HOME\emulator\emulator.exe" -avd Swole_Pixel`
2. `npm run dev`. This does five things:
   - starts local Supabase (Docker in WSL) and keeps WSL awake while dev runs;
   - applies migrations and seed files the local database hasn't had yet (`npm run db:migrate`; keeps your data);
   - copies exercise photos into the local `exercise-images` bucket (`npm run catalog:images`; about 865 downloads the first time, then only new ones; a failure only warns);
   - starts the API on :3000 (watch mode) and Metro on :8081, in turbo's terminal UI (arrow keys pick a task, Enter types into it);
   - runs `adb reverse` for 8081, 3000 and 54321, so `127.0.0.1` on the device reaches this PC;
   - checks the API: port 3000 must be free before anything starts, then dev waits for the API to answer `/health` for as long as the API has not ended (no fixed time: a cold start beside a Gradle build can take minutes; a file saved meanwhile only restarts the server). If the API's server ends by itself (a crash, a taken port) or its `tsx watch` ends first, dev stops at once and prints why with the API's own output (kept in `apps/api/.turbo/dev.log`; the API's dev process, `scripts/dev/api-watcher.mjs`, says whether it ended, in `apps/api/.turbo/dev-api.json`, ADR 0059). Dev tasks get your whole environment (`passThroughEnv: ["*"]` in turbo.json: they are never cached, so turbo's strict filtering would only take variables away).
3. Open the **Swole** dev app. A bundle takes about 3 s (`Android Bundled` in the dev output). Edits hot-reload.
- Local test account: see the comment at the bottom of `apps/mobile/.env.example`. Supabase Studio: http://127.0.0.1:54323.
- DB: `npm run db:reset` re-applies migrations and seed. `npm run db:status` shows URLs and keys. `npm run db:stop` stops Docker containers.
- Only one side: `npm run dev:api` / `npm run dev:mobile` (these don't start Supabase).
- Judge speed: `npm run dev:prod` is the same as `npm run dev`, but Metro serves production JavaScript (no dev checks, minified) to the same dev build. Debug JavaScript is several times slower, so lag seen only in `npm run dev` may not be in the app.
- Phone over Wi-Fi: no `adb reverse`. Put the PC's LAN IP in `apps/mobile/.env`.

## One-time setup (already done on this laptop)
1. `npx eas-cli login` (account in the **swole-mcp** Expo org).
2. Docker in WSL Ubuntu, from PowerShell:
   `wsl -d Ubuntu -u root -- bash /d/Coding/SwoleMCP/scripts/dev/wsl-docker-setup.sh <wsl-user>`, then `wsl --shutdown`.
   `.wslconfig` must use `networkingMode=mirrored` so Windows reaches the WSL ports.
3. `cp apps/mobile/.env.example apps/mobile/.env` and `cp apps/api/.env.example apps/api/.env`. Both point at the local stack.
4. Android SDK: `sdkmanager "cmake;3.31.6"`. Its ninja handles paths longer than 260 characters.

## Native build (only when native code / native deps / app.json plugins change)
Local, no EAS quota: `npm run android:local` (`-- --clean` to re-run prebuild). The first build downloads about 300 MB once; after that, rebuilds are incremental (about 2 min).
- It builds only the connected device's ABI and pulls React Native artifacts from Google's Maven Central mirror (`scripts/dev/fast-rn-maven.init.gradle`). repo.reactnative.dev runs at about 20 KB/s here.
- Switching between an EAS build and a local build fails with `INSTALL_FAILED_UPDATE_INCOMPATIBLE` (different signing keys). Run `adb uninstall com.swolemcp.app` first.
- EAS cloud build is still available: `npm run android:build-dev` / `npm run android:install-dev`.

## If something hangs
| Symptom | Fix |
|---|---|
| `npm run dev` prints "adb not responding" / Metro never starts, or white screen with no `Android Bundled` line | `adb kill-server`, then rerun `npm run dev` (it recreates the reverse tunnels). This happens after a WSL restart. |
| App shows "Can't reach Swole" / port 54321 unreachable | WSL stopped. Rerun `npm run dev`, which keeps WSL awake. |
| Emulator gone after `wsl --shutdown` | Restart the emulator (step 1). |
| `supabase start` fails pulling `postgrest:v17.x` | Handled by `npm run db:start`, which drops `.temp/rest-version`. That file is the cloud version cached by `supabase link`. |
| White screen for a few seconds after relaunch | The dev client is reconnecting to Metro (dev builds only). If no `Android Bundled` line shows up, see the adb row above. |
| Red box `Cannot read property 'bytecode' of undefined` | Stale Metro cache after adding a native/Babel-plugin package. Stop dev, run `npx expo start -c` once in `apps/mobile` (or delete `%TEMP%\metro-cache`), then `npm run dev`. |
| Cold start of the app takes ~50 s | Dev client on a 2 GB emulator. Don't force-stop: press `r` in the Metro terminal to reload JS (seconds). Optional: more RAM for the AVD in Android Studio → Device Manager → Edit (speedup unverified). |
| Gradle `Unable to delete ... classes.jar` | `cd apps/mobile/android; ./gradlew --stop`, end any `KotlinCompileDaemon` java process, rerun `npm run android:local`. |
| Port 8081/3000 already in use, or `npm run dev` says "The API can't start" / "did not answer" / "After dev stopped, port 3000 …" | A previous dev run is still alive: stop it, or end the `node` processes holding those ports (Windows: `netstat -ano | findstr :3000`, then `taskkill /pid <PID> /T /F`). Dev ends its whole process tree when it stops (Ctrl+C waits up to 10 s first). Otherwise the message shows the API's last output; `npm run dev:api` runs it alone. |

## Before pushing
`npm run typecheck && npm test`
