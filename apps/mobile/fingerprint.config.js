// CI sets APP_BUILD_NUMBER (run number) -> android.versionCode, and injects env into eas.json.
// Both change every run; hashing them would force a native rebuild on JS-only changes.
// sourceSkips replaces the default, so its default entry is listed again.
/** @type {import('@expo/fingerprint').Config} */
const config = {
  ignorePaths: ['eas.json'],
  sourceSkips: ['ExpoConfigVersions', 'PackageJsonAndroidAndIosScriptsIfNotContainRun'],
};
module.exports = config;
