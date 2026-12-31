const { withGradleProperties } = require('expo/config-plugins');

/**
 * Room for the last step of an Android build. Expo's 2 GB is enough to put the app's native code into the file as it is; compressing it
 * (`useLegacyPackaging`, ADR 0116) runs out there. The same on GitHub and on Expo's machines, which have 16 GB.
 */
module.exports = (config) =>
  withGradleProperties(config, (c) => {
    const key = 'org.gradle.jvmargs';
    c.modResults = [...c.modResults.filter((p) => p.key !== key), { type: 'property', key, value: '-Xmx5120m -XX:MaxMetaspaceSize=1024m' }];
    return c;
  });
