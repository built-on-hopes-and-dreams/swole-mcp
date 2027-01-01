/** What Expo writes for Gradle out of app.json and every plugin together, which is what the real build uses (ADR 0116). */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('the app’s file holds native code for phones alone, packed: no plugin adds the emulators’ back', () => {
  const app = fileURLToPath(new URL('../../apps/mobile', import.meta.url));
  const config = JSON.parse(execFileSync('npx', ['expo', 'config', '--type', 'introspect', '--json'], { cwd: app, encoding: 'utf8', env: { ...process.env, EXPO_NO_TELEMETRY: '1' }, stdio: ['ignore', 'pipe', 'ignore'] }));
  const said = (key) => config._internal.modResults.android.gradleProperties.filter((p) => p.key === key).map((p) => p.value);
  assert.deepEqual(said('reactNativeArchitectures'), ['arm64-v8a']);
  assert.deepEqual(said('expo.useLegacyPackaging'), ['true']);
});
