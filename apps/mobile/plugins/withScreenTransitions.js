// Faster, spring-shaped page transitions on Android (ADR 0019).
//
// expo-router's native stack runs Android transitions as view animations from react-native-screens'
// own anim resources, on the UI thread; their duration and curve can't be set from JavaScript.
// An app resource with the same name replaces a library's at build time, so this plugin writes our
// versions of the four `ios_from_right` resources plus one spring interpolator. Needs a native
// rebuild (npm run android:local -- --clean). Until then the stock 200 ms ios_from_right plays.
const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');
const { springPath } = require('./springCurve');

const OPEN_MS = 320; // the spring reaches the target near half of this and settles by the end
const CLOSE_MS = 200;

const anim = (from, to, ms, interpolator) => `<?xml version="1.0" encoding="utf-8"?>
<!-- Written by plugins/withScreenTransitions.js. Overrides react-native-screens' resource of the same name. -->
<translate xmlns:android="http://schemas.android.com/apk/res/android"
    android:duration="${ms}"
    android:interpolator="${interpolator}"
    android:fromXDelta="${from}"
    android:toXDelta="${to}" />
`;

const SPRING = '@interpolator/swole_spring';
const EASE_IN = '@android:interpolator/fast_out_linear_in';

const files = {
  'interpolator/swole_spring.xml': `<?xml version="1.0" encoding="utf-8"?>
<!-- Written by plugins/withScreenTransitions.js: a damped spring (damping ratio 0.8, about 1% overshoot). -->
<pathInterpolator xmlns:android="http://schemas.android.com/apk/res/android"
    android:pathData="${springPath()}" />
`,
  // Push: the new page springs in from the right; the old one slides a third to the left.
  'anim/rns_ios_from_right_foreground_open.xml': anim('100%', '0%', OPEN_MS, SPRING),
  'anim/rns_ios_from_right_background_open.xml': anim('0%', '-30%', OPEN_MS, SPRING),
  // Back: the top page leaves quickly to the right; the one under it springs back into place.
  'anim/rns_ios_from_right_foreground_close.xml': anim('0%', '100%', CLOSE_MS, EASE_IN),
  'anim/rns_ios_from_right_background_close.xml': anim('-30%', '0%', OPEN_MS, SPRING),
};

module.exports = function withScreenTransitions(config) {
  return withDangerousMod(config, [
    'android',
    (cfg) => {
      const res = path.join(cfg.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res');
      for (const [rel, xml] of Object.entries(files)) {
        const file = path.join(res, ...rel.split('/'));
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, xml);
      }
      return cfg;
    },
  ]);
};
module.exports.files = files;
