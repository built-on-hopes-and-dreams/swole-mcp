# 0060 — React Native's context keeps the Activity on screen (Library photos and sheet blur)

**Date:** 2026-12-23 · **Status:** accepted (branch claude/relational-schema) · **Settles:** 0059 §1 and §2, whose cause was open

## The symptom
Second laptop smoke test (0059): no exercise photos and "null. null" twelve times in the Library;
"Cannot set prop 'blurTargetId'" on the End workout and Sign out sheets; a rejected
`setBackgroundColorAsync`. All three native calls ask Expo's AppContext for the current Activity.

## The cause
**React Native 0.88 can stay "resumed" with no Activity (proven, from its own code).**
`ReactLifecycleStateManager.moveToOnHostResume` returns at once when the host is already resumed, and it is
the only place that gives the context an Activity when one resumes. A JavaScript reload that ends when the
Activity is gone does `moveToOnHostResume(newContext, null)` (`ReactHostImpl`, `isReloading && !isManagerResumed`):
the host is now resumed, with no Activity. The next Activity's resume is then ignored, and every
`throwingActivity` fails with `MissingActivity` until the app is paused and resumed. Main has the same code.

**The laptop's log fits that sequence (the reload itself is inferred).**
All in one process (pid 13495), after a fresh start at 07:47:
1. `adb shell input text "swoleverify1"` straight after a tap, before a field had focus. With no field
   taking text, expo-dev-menu's `onKeyUp` treats R as Reload (and P as the performance monitor: 0059 §3,
   the same mechanism, seen again after sign-out).
2. Back, 1–2 s later, closed the app instead of a keyboard: no keyboard was up. The Activity was destroyed.
3. The app was opened from the launcher: a second root view (`rootTag` 11) at 07:50:26.
4. 07:50:34 `setBackgroundColorAsync`: "The current activity is no longer available", with the app on screen.
5. 07:52:36 twelve `ExpoImageViewWrapper` constructors failed; 07:53:48 `setBlurTargetId` failed.

Not seen directly: a log line for the reload in step 1, and the inner exception of the photo and blur
errors (the laptop kept only their first lines). Line 4 shows the Activity missing in that session; that photos and
blur failed for the same reason is inferred, since both ask for it and nothing between them gave it back.

**It is not only a developer's problem.** The second way there needs no keyboard: when a background job
ends with no Activity, Expo destroys the host (`RNHeadlessAppLoader.invalidateApp`, used by the hourly
background task, 0057). `ReactHostImpl.destroy` sets its Activity to null at the end, so an app opened during that
teardown gets a new context without one. While it lasts, the photo picker, permission prompts and Health
Connect's screen fail too, not just photos and blur.

## Decision
A native module, `modules/activity-link`, holds one rule: **while an Activity is on screen, React Native's
context has that Activity.** It checks at the two moments the rule can break, after an Activity's resume and
after a new React context (Expo's `ReactActivityLifecycleListener.onResume`, which runs after React Native's
own, and `ReactNativeHostHandler.onDidCreateReactInstance`), and when the context has another or none it pauses
the host if it is resumed and resumes it with the Activity, through `ReactHost`'s public methods. So the context, its
listeners (Expo's activity results among them) and the host agree again. It logs a warning (`SwoleActivityLink`) when it does.

**Not done instead:** a patch to React Native (its Android code comes prebuilt; building it from source for one
condition costs every build); catching the errors in the image or blur components (each native module that
asks for the Activity would need it, and the state would stay broken); a retry in JavaScript (it can't see the state).
Remove the module when React Native updates the Activity in `moveToOnHostResume`.

## Tests
- `modules/activity-link/android/src/test`: the rule over a host with React Native's rules (6 tests; Gradle's `testDebugUnitTest`, also run here with plain JUnit).
- Run once here, not kept in the repo (it needs a Kotlin compiler): the real `ReactLifecycleStateManager.kt`
  and `ReactContext.java` from node_modules, `ReactHostImpl`'s activity lines around them, and this module.
  Reload, Back, open: the context's Activity is null without the module and the one on screen with it. The
  same for an app opened during a background teardown. A plain reload on screen is right in both.

## Not covered
- No Android SDK here: the Gradle build and a device run are still to do. Native rebuild needed.
- An app opened during a background teardown may also lose its root view (`destroy` clears the attached
  surfaces). Seen in the source, not observed; this module doesn't address it.

## On a phone
Open the Library: photos show. To force the old failure in a dev build: shake for the dev menu, tap Reload, press Back
until the app closes while it is still loading, open it again, then Library and Profile > Sign out: photos and blur
show, and `adb logcat -s SwoleActivityLink` has one line.
