// Keep per-run values out of the native fingerprint so JS-only changes ship as OTA updates.
// sourceSkips replaces the default, so its default entry is listed again.
// Reanimated's static feature flags are read from package.json at native build time, a key the
// fingerprint doesn't hash, so they are added here: changing one must start a new native build.
const { reanimated } = require('./package.json');

/** @type {import('@expo/fingerprint').Config} */
const config = {
  ignorePaths: ['eas.json'],
  sourceSkips: ['ExpoConfigVersions', 'PackageJsonAndroidAndIosScriptsIfNotContainRun'],
  extraSources: [
    {
      type: 'contents',
      id: 'reanimatedStaticFeatureFlags',
      contents: JSON.stringify(reanimated.staticFeatureFlags),
      reasons: ['reanimatedStaticFeatureFlags'],
    },
  ],
};
module.exports = config;
