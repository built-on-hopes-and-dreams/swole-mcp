import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { catalogLevels, libraryMinSdk, repoSdk, sdkProblems } from './android-sdk.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const levels = { compileSdk: 37, targetSdk: 36, minSdk: 24 };

test('reads the catalog and a library’s own minSdk', () => {
  assert.deepEqual(catalogLevels('[versions]\nminSdk = "24"\ntargetSdk = "36"\ncompileSdk = "37"\n'), levels);
  assert.equal(libraryMinSdk('', 'HealthConnect_minSdkVersion=26\n'), 26);
  assert.equal(libraryMinSdk(`minSdk = (getExtOrDefault("minSdkVersion", 26))`, null), 26);
  assert.equal(libraryMinSdk(`minSdkVersion safeExtGet('minSdkVersion', 16)`, ''), 16);
  assert.equal(libraryMinSdk('minSdkVersion rootProject.ext.minSdkVersion', ''), null);
});

test('a pinned compile or target SDK is caught: the pin that broke checkDebugAarMetadata (compileSdk 36 under Expo 58)', () => {
  const found = sdkProblems({ catalog: levels, expo: levels, android: { compileSdkVersion: 36, targetSdkVersion: 36 }, libraries: [] });
  assert.equal(found.length, 2);
  assert.match(found[0], /compileSdkVersion 36.*now 37/);
});

test('a library built for a higher minSdk than the app’s is caught', () => {
  const lib = [{ name: 'react-native-health-connect', minSdk: 26 }];
  assert.equal(sdkProblems({ catalog: levels, expo: levels, android: {}, libraries: lib }).length, 1);
  assert.deepEqual(sdkProblems({ catalog: levels, expo: levels, android: { minSdkVersion: 26 }, libraries: lib }), []);
});

test('a config plugin of the app writing an SDK level is caught: one place sets them', () => {
  const plugins = [{ name: 'withX.js', source: "withGradleProperties(c, { 'android.minSdkVersion': '26' })" }];
  assert.equal(sdkProblems({ catalog: levels, expo: levels, android: {}, libraries: [], plugins }).length, 1);
});

test('the repo: the Expo SDK owns compile and target SDK, and the app’s minSdk covers every native library', () => {
  assert.deepEqual(sdkProblems(repoSdk(root)), []);
});
