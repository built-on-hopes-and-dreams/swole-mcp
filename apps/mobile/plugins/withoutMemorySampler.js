const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

/**
 * Android's memory sampler (GWP-ASan) off for the app. In about one start in a hundred Android 14 and later watch an app's memory, and
 * the sampler's own walk over the call stack can step off the stack that Hermes compiles on, which ends the app as it opens. Seen on the
 * x86_64 test phone only; no fault of the app's memory (https://github.com/meta/hermes/issues/2225, https://github.com/software-mansion/react-native-reanimated/issues/10960).
 */
module.exports = (config) =>
  withAndroidManifest(config, (c) => {
    AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults).$['android:gwpAsanMode'] = 'never';
    return c;
  });
