/**
 * Who owns the Android SDK levels (ADR 0058). React Native's version catalog
 * (node_modules/react-native/gradle/libs.versions.toml) sets compileSdk, targetSdk and minSdk for every
 * module of the build: the app's settings read it as `libs`, and Expo's root project plugin takes its
 * numbers (its own defaults apply only when the catalog names none). Each Expo SDK moves them together
 * with the modules that need them (Expo 58's need compileSdk 37). So:
 *
 * - the app never pins compileSdkVersion or targetSdkVersion (expo-build-properties in app.json): a pin
 *   outlives the SDK it was written for, which is how compileSdk 36 broke checkDebugAarMetadata;
 * - the app's minSdk (its own, else the catalog's) is at least that of every native project the build
 *   links: the floor a library declares as its default is the one it is built and published for
 *   (Health Connect and ExecuTorch: 26). The projects are the ones autolinking itself resolves (Expo
 *   modules and React Native libraries, the app's own modules, and dependencies of dependencies, which
 *   Expo's autolinking links too), not the app's package.json;
 * - the app sets its minSdk in one place, expo-build-properties: none of its own config plugins writes
 *   an android.*SdkVersion gradle property.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** compileSdk, targetSdk and minSdk of React Native's version catalog: its `[versions]` table's `key = "N"` entries. */
export function catalogLevels(toml) {
  const versions = new Map();
  let table = null;
  for (const raw of toml.split('\n')) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const header = /^\[([^\]]+)\]$/.exec(line);
    if (header) {
      table = header[1].trim();
      continue;
    }
    const entry = /^([\w.-]+)\s*=\s*"([^"]*)"$/.exec(line);
    if (table === 'versions' && entry) versions.set(entry[1], entry[2]);
  }
  const level = (name) => {
    const v = versions.get(name);
    if (v === undefined || !/^\d+$/.test(v)) throw new Error(`React Native's version catalog names no ${name} in [versions] (found ${v ?? 'none'})`);
    return Number(v);
  };
  return { compileSdk: level('compileSdk'), targetSdk: level('targetSdk'), minSdk: level('minSdk') };
}

/** expo-build-properties' Android options in app.json, or {}. */
export function buildProperties(appJson) {
  const entry = (appJson.expo?.plugins ?? []).find((p) => Array.isArray(p) && p[0] === 'expo-build-properties');
  return entry?.[1]?.android ?? {};
}

/**
 * The minSdk a native library declares as its own: `<Prefix>_minSdkVersion=N` in its gradle.properties,
 * or the fallback in `…("minSdkVersion", N)` in its build.gradle. Null when it declares none (it takes
 * the app's).
 */
export function libraryMinSdk(gradle, properties) {
  const fromProperties = /^\w*_minSdkVersion\s*=\s*(\d+)/m.exec(properties ?? '');
  if (fromProperties) return Number(fromProperties[1]);
  const fromGradle = /\(\s*["']minSdkVersion["']\s*,\s*(\d+)\s*\)/.exec(gradle ?? '');
  return fromGradle ? Number(fromGradle[1]) : null;
}

/**
 * The Android projects the build links, as autolinking resolves them: `resolve` (Expo modules) and
 * `react-native-config` (React Native libraries), each a name and its android directory.
 */
export function linkedProjects(resolved, reactNative) {
  const out = new Map();
  for (const m of resolved.modules ?? []) for (const p of m.projects ?? []) out.set(p.sourceDir, `${m.packageName}${m.projects.length > 1 ? ` (${p.name})` : ''}`);
  for (const [name, d] of Object.entries(reactNative.dependencies ?? {})) {
    const android = d.platforms?.android;
    if (android?.sourceDir && !out.has(android.sourceDir)) out.set(android.sourceDir, name);
  }
  return [...out].map(([dir, name]) => ({ name, dir }));
}

/** What breaks the rules above, as sentences (empty: none). `plugins`: the app's own config plugins, by file name. */
export function sdkProblems({ catalog, android, libraries, plugins = [] }) {
  const out = [];
  for (const { name, source } of plugins)
    for (const m of source.matchAll(/android\.(minSdk|compileSdk|targetSdk)Version/g)) out.push(`plugins/${name} writes ${m[0]}: the app sets SDK levels only in app.json (expo-build-properties)`);
  for (const key of ['compileSdkVersion', 'targetSdkVersion'])
    if (android[key] !== undefined) out.push(`app.json pins android ${key} ${android[key]} (expo-build-properties): the Expo SDK sets it (now ${catalog[key.replace('Version', '')]}), remove the pin`);
  const minSdk = android.minSdkVersion ?? catalog.minSdk;
  if (minSdk < catalog.minSdk) out.push(`app.json's minSdkVersion ${minSdk} is below React Native's ${catalog.minSdk}`);
  for (const { name, minSdk: needs } of libraries)
    if (needs !== null && needs > minSdk) out.push(`${name} is built for minSdk ${needs}, the app's is ${minSdk}: raise minSdkVersion in app.json (expo-build-properties)`);
  return out;
}

/** Runs autolinking's own resolution for Android in the app (JSON out). */
function autolinking(app, command) {
  const bin = join(app, '../../node_modules/expo-modules-autolinking/bin/expo-modules-autolinking.js');
  return JSON.parse(execFileSync(process.execPath, [bin, command, '-p', 'android', '--json'], { cwd: app, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
}

/** The repo's numbers: the catalog, app.json, every native project the build links and the app's config plugins. */
export function repoSdk(root) {
  const read = (p) => readFileSync(join(root, p), 'utf8');
  const app = join(root, 'apps/mobile');
  const tryRead = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : null);
  const libraries = linkedProjects(autolinking(app, 'resolve'), autolinking(app, 'react-native-config')).map(({ name, dir }) => {
    const gradle = tryRead(join(dir, 'build.gradle')) ?? tryRead(join(dir, 'build.gradle.kts'));
    if (gradle === null) throw new Error(`${name}: autolinking links ${dir}, which has no build.gradle`);
    return { name, minSdk: libraryMinSdk(gradle, tryRead(join(dir, 'gradle.properties'))) };
  });
  return {
    catalog: catalogLevels(read('node_modules/react-native/gradle/libs.versions.toml')),
    android: buildProperties(JSON.parse(read('apps/mobile/app.json'))),
    libraries,
    plugins: readdirSync(join(root, 'apps/mobile/plugins'))
      .filter((f) => /\.[cm]?js$/.test(f))
      .map((name) => ({ name, source: read(`apps/mobile/plugins/${name}`).replace(/^\s*\/\/.*$/gm, '') })),
  };
}
