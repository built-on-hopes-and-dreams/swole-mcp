import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { catalogLevels, libraryMinSdk, linkedProjects, repoSdk, sdkProblems } from './android-sdk.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const levels = { compileSdk: 37, targetSdk: 36, minSdk: 24 };

test('reads the catalog’s [versions] table and a library’s own minSdk', () => {
  assert.deepEqual(catalogLevels('[versions]\n# Android versions\nminSdk = "24"\ntargetSdk = "36"\ncompileSdk = "37"\n[libraries]\ncompileSdk = { module = "x" }\n'), levels);
  assert.throws(() => catalogLevels('[libraries]\ncompileSdk = "37"\n'), /names no compileSdk in \[versions\]/);
  assert.equal(libraryMinSdk('', 'HealthConnect_minSdkVersion=26\n'), 26);
  assert.equal(libraryMinSdk(`minSdk = (getExtOrDefault("minSdkVersion", 26))`, null), 26);
  assert.equal(libraryMinSdk(`minSdkVersion safeExtGet('minSdkVersion', 16)`, ''), 16);
  assert.equal(libraryMinSdk('minSdkVersion rootProject.ext.minSdkVersion', ''), null);
});

test('an SDK upgrade where React Native’s catalog moves ahead of Expo’s own defaults is fine: the catalog is what the build uses', () => {
  assert.deepEqual(sdkProblems({ catalog: { compileSdk: 38, targetSdk: 37, minSdk: 24 }, android: {}, libraries: [] }), []);
});

test('a pinned compile or target SDK is caught: the pin that broke checkDebugAarMetadata (compileSdk 36 under Expo 58)', () => {
  const found = sdkProblems({ catalog: levels, android: { compileSdkVersion: 36, targetSdkVersion: 36 }, libraries: [] });
  assert.equal(found.length, 2);
  assert.match(found[0], /compileSdkVersion 36.*now 37/);
});

test('a library built for a higher minSdk than the app’s is caught', () => {
  const lib = [{ name: 'react-native-health-connect', minSdk: 26 }];
  assert.equal(sdkProblems({ catalog: levels, android: {}, libraries: lib }).length, 1);
  assert.deepEqual(sdkProblems({ catalog: levels, android: { minSdkVersion: 26 }, libraries: lib }), []);
});

test('the libraries are what autolinking links: Expo modules and React Native libraries, once each', () => {
  const resolved = { modules: [{ packageName: 'expo-a', projects: [{ name: 'expo-a', sourceDir: '/n/expo-a/android' }] }] };
  const reactNative = { dependencies: { 'rn-b': { platforms: { android: { sourceDir: '/n/rn-b/android' } } }, 'expo-a': { platforms: { android: { sourceDir: '/n/expo-a/android' } } }, 'ios-only': { platforms: { android: null } } } };
  assert.deepEqual(linkedProjects(resolved, reactNative), [
    { name: 'expo-a', dir: '/n/expo-a/android' },
    { name: 'rn-b', dir: '/n/rn-b/android' },
  ]);
});

test('a config plugin of the app writing an SDK level is caught: one place sets them', () => {
  const plugins = [{ name: 'withX.js', source: "withGradleProperties(c, { 'android.minSdkVersion': '26' })" }];
  assert.equal(sdkProblems({ catalog: levels, android: {}, libraries: [], plugins }).length, 1);
});

test('the repo: the Expo SDK owns compile and target SDK, and the app’s minSdk covers every native project the build links, dependencies of dependencies too', () => {
  const sdk = repoSdk(root);
  assert.ok(sdk.libraries.some((l) => l.name === 'react-native-health-connect' && l.minSdk === 26), 'Health Connect is linked, built for 26');
  assert.ok(sdk.libraries.some((l) => l.name === '@expo/dom-webview'), 'a dependency of a dependency is linked and checked');
  assert.deepEqual(sdkProblems(sdk), []);
});
