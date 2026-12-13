# 0019 — Snappy, spring-shaped page transitions

**Date:** 2026-12-13 · **Status:** accepted

## Context
Page pushes used `slide_from_right`. On Android, react-native-screens plays it as a view animation
from its own resources: 400 ms (`config_mediumAnimTime`), no easing to speak of. It felt slow. The
user asked for snappier, and springy if that costs no performance.

Native-stack Android transitions can't take a duration or a curve from JavaScript
(`transitionDuration` is iOS only; react-native-screens `types.d.ts`). A JavaScript stack
(`expo-router/js-stack`) could take a spring config, but would swap the navigator under every
screen for an effect the native stack can do itself. Android merges resources with the app's own
winning over a library's of the same name
(https://developer.android.com/build/manage-manifests#merge-priorities applies the same priority to
resources: https://developer.android.com/studio/write/add-resources#resource_merging).

## Decision
- Every native stack uses `ios_from_right` (`navigation/transitions.ts`): the new page comes in
  from the right while the old one slides a third to the left.
- `plugins/withScreenTransitions.js` writes app resources that replace react-native-screens' four
  `rns_ios_from_right_*` anims: push 320 ms on a spring curve (95% there by ~140 ms, about 1%
  overshoot, then settles), back 200 ms ease-in for the leaving page with the page underneath
  springing back.
- The spring is a real damped-spring curve (damping ratio 0.8) sampled into a
  `<pathInterpolator>` path (`plugins/springCurve.js`).

## Consequences
- No runtime cost: it's the same view animation on the UI thread, only the curve and length differ;
  JavaScript does nothing during the slide, so a busy JS thread can't make it stutter.
- Needs a native rebuild (`npm run android:local -- --clean`) and changes the native fingerprint.
  Without the rebuild the stock 200 ms `ios_from_right` plays.
- A react-native-screens upgrade that renames those resources would silently drop the override;
  `test/screen-transitions.test.mjs` fails if the names no longer exist.
- Tab switches stay instant; drawers keep their Reanimated spring (UI thread).
