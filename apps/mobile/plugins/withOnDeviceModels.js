// Android build settings that react-native-executorch (on-device smart search, ADR 0027) needs.
// - reactNativeArchitectures arm64-v8a,x86_64: the library ships native code for these two only,
//   so a 32-bit build would install and then fail to load it. The local build script still passes
//   -PreactNativeArchitectures=<device abi>, which wins over this.
// Its minSdk 26 is the app's minSdkVersion, set in one place for every library that needs it:
// expo-build-properties in app.json (ADR 0058, checked by scripts/check/android-sdk.mjs).
// Changing this needs a native rebuild.
const { withGradleProperties } = require('expo/config-plugins');

const PROPERTIES = {
  reactNativeArchitectures: 'arm64-v8a,x86_64',
};

module.exports = function withOnDeviceModels(config) {
  return withGradleProperties(config, (c) => {
    c.modResults = c.modResults.filter((p) => !(p.type === 'property' && p.key in PROPERTIES));
    for (const [key, value] of Object.entries(PROPERTIES)) c.modResults.push({ type: 'property', key, value });
    return c;
  });
};
