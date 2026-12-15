// Android build settings that react-native-executorch (on-device smart search, ADR 0027) needs.
// - minSdkVersion 26 (Android 8.0): the library's minimum. React Native's default is 24.
// - reactNativeArchitectures arm64-v8a,x86_64: the library ships native code for these two only,
//   so a 32-bit build would install and then fail to load it. The local build script still passes
//   -PreactNativeArchitectures=<device abi>, which wins over this.
// Expo's Gradle settings read android.minSdkVersion from gradle.properties (the same property
// expo-build-properties writes). Changing this needs a native rebuild.
const { withGradleProperties } = require('expo/config-plugins');

const PROPERTIES = {
  'android.minSdkVersion': '26',
  reactNativeArchitectures: 'arm64-v8a,x86_64',
};

module.exports = function withOnDeviceModels(config) {
  return withGradleProperties(config, (c) => {
    c.modResults = c.modResults.filter((p) => !(p.type === 'property' && p.key in PROPERTIES));
    for (const [key, value] of Object.entries(PROPERTIES)) c.modResults.push({ type: 'property', key, value });
    return c;
  });
};
