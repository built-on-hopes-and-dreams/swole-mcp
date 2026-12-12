// Keep per-run values out of the native fingerprint so JS-only changes ship as OTA updates.
// sourceSkips replaces the default, so its default entry is listed again.
/** @type {import('@expo/fingerprint').Config} */
const config = {
  ignorePaths: ['eas.json'],
  sourceSkips: ['ExpoConfigVersions', 'PackageJsonAndroidAndIosScriptsIfNotContainRun'],
};
module.exports = config;
