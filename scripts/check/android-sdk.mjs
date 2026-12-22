/**
 * Who owns the Android SDK levels (ADR 0058). React Native's version catalog
 * (node_modules/react-native/gradle/libs.versions.toml) and Expo's root project plugin, which falls back
 * to the same numbers, set compileSdk, targetSdk and minSdk for every module of the build; each Expo SDK
 * moves them together with the modules that need them (Expo 58's need compileSdk 37). So:
 *
 * - the app never pins compileSdkVersion or targetSdkVersion (expo-build-properties in app.json): a pin
 *   outlives the SDK it was written for, which is how compileSdk 36 broke checkDebugAarMetadata;
 * - the app's minSdk (its own, else the catalog's) is at least every native library's own: the floor a
 *   library declares as its default is the one it is built and published for (Health Connect and
 *   ExecuTorch: 26);
 * - the app sets its minSdk in one place, expo-build-properties: none of its own config plugins writes
 *   an android.*SdkVersion gradle property.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** compileSdk, targetSdk and minSdk of React Native's version catalog. */
export function catalogLevels(toml) {
  const level = (name) => {
    const m = new RegExp(`^${name}\\s*=\\s*"(\\d+)"`, 'm').exec(toml);
    if (!m) throw new Error(`React Native's version catalog names no ${name}`);
    return Number(m[1]);
  };
  return { compileSdk: level('compileSdk'), targetSdk: level('targetSdk'), minSdk: level('minSdk') };
}

/** The defaults Expo's root project plugin falls back to (getVersionOrDefault("compileSdk", "37")). */
export function expoDefaults(kotlin) {
  const level = (name) => {
    const m = new RegExp(`getVersionOrDefault\\("${name}",\\s*"(\\d+)"\\)`).exec(kotlin);
    if (!m) throw new Error(`Expo's root project plugin names no default ${name}`);
    return Number(m[1]);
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

/** What breaks the rules above, as sentences (empty: none). `plugins`: the app's own config plugins, by file name. */
export function sdkProblems({ catalog, expo, android, libraries, plugins = [] }) {
  const out = [];
  for (const { name, source } of plugins)
    for (const m of source.matchAll(/android\.(minSdk|compileSdk|targetSdk)Version/g)) out.push(`plugins/${name} writes ${m[0]}: the app sets SDK levels only in app.json (expo-build-properties)`);
  for (const level of ['compileSdk', 'targetSdk'])
    if (catalog[level] !== expo[level]) out.push(`React Native's catalog has ${level} ${catalog[level]} but Expo's plugin falls back to ${expo[level]}: this Expo SDK and React Native don't match`);
  for (const key of ['compileSdkVersion', 'targetSdkVersion'])
    if (android[key] !== undefined) out.push(`app.json pins android ${key} ${android[key]} (expo-build-properties): the Expo SDK sets it (now ${catalog[key.replace('Version', '')]}), remove the pin`);
  const minSdk = android.minSdkVersion ?? catalog.minSdk;
  if (minSdk < catalog.minSdk) out.push(`app.json's minSdkVersion ${minSdk} is below React Native's ${catalog.minSdk}`);
  for (const { name, minSdk: needs } of libraries)
    if (needs !== null && needs > minSdk) out.push(`${name} is built for minSdk ${needs}, the app's is ${minSdk}: raise minSdkVersion in app.json (expo-build-properties)`);
  return out;
}

/** The repo's numbers: the catalog, Expo's defaults, app.json and every native library the app depends on (and its own modules). */
export function repoSdk(root) {
  const read = (p) => readFileSync(join(root, p), 'utf8');
  const tryRead = (p) => (existsSync(join(root, p)) ? read(p) : null);
  const app = JSON.parse(read('apps/mobile/package.json'));
  const names = Object.keys(app.dependencies ?? {});
  const libraries = [];
  const add = (name, dir) => {
    const gradle = tryRead(`${dir}/android/build.gradle`) ?? tryRead(`${dir}/android/build.gradle.kts`);
    if (gradle === null) return;
    libraries.push({ name, minSdk: libraryMinSdk(gradle, tryRead(`${dir}/android/gradle.properties`)) });
  };
  for (const name of names) add(name, existsSync(join(root, 'apps/mobile/node_modules', name)) ? `apps/mobile/node_modules/${name}` : `node_modules/${name}`);
  for (const d of readdirSync(join(root, 'apps/mobile/modules'), { withFileTypes: true })) if (d.isDirectory()) add(`modules/${d.name}`, `apps/mobile/modules/${d.name}`);
  return {
    catalog: catalogLevels(read('node_modules/react-native/gradle/libs.versions.toml')),
    expo: expoDefaults(read('node_modules/expo-modules-autolinking/android/expo-gradle-plugin/expo-autolinking-plugin/src/main/kotlin/expo/modules/plugin/ExpoRootProjectPlugin.kt')),
    android: buildProperties(JSON.parse(read('apps/mobile/app.json'))),
    libraries,
    plugins: readdirSync(join(root, 'apps/mobile/plugins'))
      .filter((f) => /\.[cm]?js$/.test(f))
      .map((name) => ({ name, source: read(`apps/mobile/plugins/${name}`).replace(/^\s*\/\/.*$/gm, '') })),
  };
}
