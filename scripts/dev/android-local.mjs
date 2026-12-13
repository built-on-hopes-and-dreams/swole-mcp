// Local native dev build → installs on the connected emulator/phone. No EAS quota used.
// Run after native changes (new native module, app.json plugins). JS-only changes need just `npm run dev`.
//   npm run android:local            (incremental; ~1-3 min after the first build)
//   npm run android:local -- --clean (re-runs `expo prebuild --clean` first)
import { execFileSync, execSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const mobile = join(root, 'apps/mobile');
const win = process.platform === 'win32';
const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
const adb = sdk ? join(sdk, 'platform-tools', win ? 'adb.exe' : 'adb') : 'adb';

const env = { ...process.env };
// Norton (and similar) intercept TLS: let Java trust the Windows certificate store.
if (win) env.JAVA_TOOL_OPTIONS = [env.JAVA_TOOL_OPTIONS, '-Djavax.net.ssl.trustStoreType=Windows-ROOT'].filter(Boolean).join(' ');

if (process.argv.includes('--clean') || !existsSync(join(mobile, 'android'))) {
  execSync('npx expo prebuild --platform android --clean --no-install', { cwd: mobile, stdio: 'inherit', env });
}

// SDK CMake 3.22.1 bundles ninja 1.10, which can't create paths > 260 chars on Windows (codegen
// object paths here are ~295). CMake >= 3.31 bundles ninja 1.12 (long-path aware). Point AGP at it
// via local.properties `cmake.dir` (https://developer.android.com/studio/projects/install-ndk).
if (win && sdk) {
  const cmakes = existsSync(join(sdk, 'cmake')) ? readdirSync(join(sdk, 'cmake')) : [];
  const ok = cmakes.filter((v) => { const [a, b] = v.split('.').map(Number); return a > 3 || (a === 3 && b >= 31); }).sort().pop();
  if (!ok) {
    console.error('Install a long-path-aware CMake once:  sdkmanager "cmake;3.31.6"');
    process.exit(1);
  }
  const props = join(mobile, 'android', 'local.properties');
  const line = `cmake.dir=${join(sdk, 'cmake', ok).replaceAll('\\', '\\\\').replace(':', '\\:')}`;
  const current = existsSync(props) ? readFileSync(props, 'utf8') : `sdk.dir=${sdk.replaceAll('\\', '\\\\').replace(':', '\\:')}\n`;
  writeFileSync(props, current.replace(/^cmake\.dir=.*\n?/m, '').trimEnd() + `\n${line}\n`);
}

// Build only the ABI of the connected device (4x faster than all ABIs).
let abi = 'x86_64';
try {
  abi = execFileSync(adb, ['shell', 'getprop', 'ro.product.cpu.abi'], { encoding: 'utf8' }).trim() || abi;
} catch {
  console.log(`adb: no device; building ${abi}`);
}

const gradlew = join(mobile, 'android', win ? 'gradlew.bat' : 'gradlew');
execFileSync(
  gradlew,
  ['app:installDebug', '-I', join(root, 'scripts/dev/fast-rn-maven.init.gradle'), `-PreactNativeArchitectures=${abi}`, '--console=plain'],
  { cwd: join(mobile, 'android'), stdio: 'inherit', env, shell: win },
);

// Open the dev client against local Metro (start it with `npm run dev`).
try {
  execFileSync(adb, ['shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', 'swole://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8081']);
} catch {}
