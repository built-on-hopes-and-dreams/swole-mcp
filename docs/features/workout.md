# Workout (start + active workout)

**Status:** in progress (templates are real: see templates.md; history: workout-history.md)
**Owner area:** mobile + shared

## What
Home → Start workout → empty or template (summary first) → active workout → slide to finish → recap. The user can leave the workout and roam the app; a docked bar brings them back.

## Where
- shared: `packages/shared/src/set-types.ts` (`SET_TYPES` registry, `setTypesFor`, `setLabels`), `workout.ts` (document schema, `WORKOUT_STATS`, `muscleStimulus`, `headlineStat`), `templates.ts` (see templates.md), `sync.ts` (push contract).
- mobile data: `src/data/db.ts` (per-user SQLite + `useLocal`), `src/data/sync.ts` (outbox engine), wired in `src/user/UserScope.tsx`.
- mobile feature: `src/features/workout/` (`active.ts` store, `hooks.ts`, `history.ts`, `ExerciseCard.tsx`, `SetOptionsSheet.tsx`, `MuscleSummary.tsx`, `ActiveWorkoutBar.tsx`, `format.ts`, `PlanContext.tsx` + `planEdits.ts` + `planTarget.ts` + `PlanCards.tsx` (one card for live / plan / view, ADR 0023)), `src/features/exercises/` (library, see exercise-library.md).
- routes: `app/(app)/(main)/index.tsx` (dashboard), `workout/start`, `workout/template/[id]`, `workout/active`, `workout/add`, `workout/recap/[id]`.
- kit: `ui/StatStrip`, `Checkbox`, `CountBadge`, `Chip`, `NumberCell`, `SlideToConfirm`, `dialog/DialogHost` (`confirm`, `sheet`), `picker/useAnchoredPicker`, `SwipeToDelete` (hold-and-swipe: gesture-handler pan with `activateAfterLongPress`), `NoteField`, `HoldRing` (countdown pill), `duration/DurationInput` (min/sec wheels, hours when max ≥ 1 h, preset chips), `duration/DurationSheet`, `reorder/Reorder` (`ReorderProvider` + `ReorderHandle`).

## Decisions
- Local-first, outbox sync: ADR 0008. The active workout is a local draft row; finishing = one transaction (workout + outbox, draft deleted).
- Nothing is a fixed field: set values are `{ metricId: SI }`, columns come from the exercise's metrics, totals from `WORKOUT_STATS` (ADR 0007).
- Ticked sets are ranked live: a top-3 result shows a medal on the set number and a notice, the header strip counts PRs, and tapping a done set's number shows its performance (docs/features/performance.md).
- Unfinished sets are dropped from the saved record. "Update template" compares the *plan* (all sets) with the template, so skipping sets doesn't count as a change (ADR 0023).
- Cards open independently (no accordion) and animate with `ui/Collapsible` (theme spring, UI thread): only space below the header changes, so the tapped header never moves. `ui/useScrollHold` reserves bottom space before a collapse so the ScrollView can't clamp and jump.
- Set types are data: the catalog lists structural types per exercise (`warmup, main, cooldown`, + `left, right` for one-side moves); technique types (drop, failure) are added when the exercise's metrics fit (`setTypesFor`). Snapshotted on the workout exercise. Warm-up/cool-down don't count toward totals.
- Set number opens a sheet: type, rest after set, set note, delete. Hold a set row ~0.3 s, then swipe left to delete (confirm); moving before the hold ends scrolls the list. Rest shows in the set column under the set number (smaller number, same row height); tap it to change.
- Column unit (kg/lb) is per exercise in the workout (`display`), values stay SI.

- Reorder exercises: hold a card header still for 1 s (HoldRing counts down), then drag. Gesture-handler pan with `activateAfterLongPress`, so moving early fails it and the list scrolls as normal. While dragging, the list behind blurs (`ui/backdrop/Backdrop` over a `BlurTargetView` around the list) and cards show as compact rows; the held one lifts under the finger; drop calls `moveExercise`. Custom, not react-native-sortables: that library exposes no hold progress for the ring, and our cards hold inputs and swipe rows.
- Durations (rest after set, rest for all sets, header countdown, and Time set values via `NumberCell` → `ui/duration/DurationCell`) use one `DurationInput`: react-native-timer-picker wheels (themed, on gesture-handler's FlatList for sheets), not a fixed list. Header `WorkoutTimer`: countdown or stopwatch, with a ring around the button (`ui/ProgressFrame`, driven per frame by `useTimerRing`; countdown = one turn to zero, stopwatch = one turn a minute with the finished lap shown lighter). Tapping it while running opens the live timer sheet (big ring, ±5/10/30 s, stop). A stopwatch's Stop pauses it: the time stays (to the millisecond) until Reset; Continue resumes. ± keeps the start fixed and changes the length, and the ring eases to the new fraction. "Done" clears itself after 4 s. One shared timer (`features/workout/timer.ts`, in memory, tagged with the workout id): ticking a set with a rest starts its countdown (replacing any running timer), unticking cancels it; the set's rest tag shows the live time and an emptying bar.

- End-of-countdown beeps and vibration are native (ADR 0009, `modules/workout-alert`, armed from `timer.ts` via `timerAlert.ts`).
- Header: one fixed-height row (`BAR_H` 38): left chevron (Home), session time, timer (`WorkoutTimer height`; the ring sits inside that height in every state), End. Title below it. Slide to finish refuses an empty name: it springs back, the name field shakes (`ui/useShake`) and gets focus. The draft uses `workoutDraftSchema` (name may be empty).
- Card actions (rest for all, note, replace, remove) are `ui/IconAction`: glyph only, label shown as a tooltip while held. Cards run edge to edge (8 px inside); set rows use `ui/cellSize` `CELL_H` (36) for cells, set number, checkbox and Add set. Every set row is `CELL_H` tall with or without rest, and sets sit one theme `sm` (8) apart. The set number and rest tag share the 36 dp column; their hit areas reach 8 dp left, 4 dp right and into the gap.
- Muscles box (`MuscleSummary`): `stimulusByGroup` (shared) rolls muscles into top-level groups; tap a group for its muscles, tap the header to fold the box. Inside the box, a horizontal-only pan (not a nested ScrollView: on Android that made the screen jump) swipes between the muscle list and the body page (slot for the 3D body, not built yet).
- Zero-lag open: the active screen renders header, stats and skeleton cards first, and mounts the cards after the push animation (`lib/useTransitionReady`, native-stack `transitionEnd`). The skeleton (`ExerciseCardSkeleton`) copies the real card's header and, for open cards, its body rows, so nothing shifts when the cards mount. Measured in the dev build: fully shown 1.25 s → 0.7 s.
- Durations in a set row, rest tags and the Rest chip open `ui/duration/DurationPopover` on the field itself (PickerHost popover: darkened app, selected row on the field, tap outside keeps the value). The header countdown keeps its sheet (mode choice).
- Leaving a field: `ui/focus/BlurOutside` (root) catches taps outside a field. Keypad fields: it passes the tap to the native field module, which blurs the focused field unless the tap landed on a keypad field (ADR 0016). System-keyboard fields (notes, title) blur, also when the keyboard closes.
- Focus dim: while a field is being edited, everything else darkens (`ui/focus/FocusDim`). Set fields light their set row (`keypad.pad().group`); the exercise note and workout name light themselves (`ui/focus/textSpotlight`, from their focus/blur events; a blur clears only its own group). Copied into a shared value, so it never re-renders the list (ADR 0015, 0016). Overlays: dropdowns and pickers darken, reordering blurs (`ui/backdrop/Backdrop`).
- Set inputs are native Android fields typed on the app keypad (`modules/keypad-field`, ADR 0016). Android owns focus (on the tap itself), the highlight (focused background, same frame), the selection and every edit; keys from the JS pad go to the focused field at its selection (`KeyRules`). `ui/keypad/fields.ts` only mirrors native focus for the pad, the spotlight and Next/Previous (skip done sets and collapsed cards; Next on the last closes). Edits go to the store's typing buffer (ADR 0013); a field saves when the pad closes or it goes away, and tick/delete/finish flush the buffer first. iOS falls back to a system number keyboard.
- `KeypadScrollView` (react-native-keyboard-controller `KeyboardAwareScrollView`) keeps both keypad fields and notes above the pad or the system keyboard. The keypad field is scrolled into view up or down when it gets focus, and again on the next key if the user scrolled it away. The pad spacer shrinks with the pad on close, so the list doesn't jump.
- Duration popovers commit the moment they start closing, not after the fade.
- Haptics (ADR 0020, `lib/haptics.ts`): keypad keys, set tick, card header tap, a detent per dial step and per reorder slot (paced 35 ms).
- Duration dials keep the step showing at the instant of the tap outside, mid-fling too (`ui/duration/dialCapture.ts`, tested): each wheel's offset is read through the FlatList given to the picker (`captureFlatList`), and popovers close on touch-down. `DurationInput` reports every step, so a sheet's button gets what is on screen.
- Auto-advance (`features/workout/autoAdvance.ts`, tested): the tick that finishes an exercise pops (Checkbox, theme base), then after 650 ms that card closes and the next exercise with an open set opens (wrapping to the top) and scrolls into view (`showBlock`). Only a tick starts it; any touch on the screen in the pause cancels it; it re-checks the workout and skips if the keypad is open; backgrounding applies it at once. End is an outline until every set is done (`allSetsDone`), then solid.

## Next
- `POST /sync/push` + `workouts` table (outbox rows wait until then; Home shows "waiting to sync").
- Auto-scroll while reordering a list taller than the screen, notification when a countdown ends while the app is closed, iOS side of the alert module, keep the timer across app restarts, routines, 3D body in the MuscleSummary slot, per-muscle size weights for `muscleStimulus`.

## Gotchas
- Android: React Native's `TextInput` holds the parent ScrollView from touch-down and focuses only from JS. Keypad fields are a stock `EditText` instead (ADR 0016); notes still use `TextInput`.
- A new or changed native module needs `npm run android:local -- --clean`; a JS reload doesn't load native code.
- `DialogHost.sheet()` content renders at the app root, outside UserScope: pass stores/data in as props.
- `useScrollHold` settle time must outlast the spring (1 s); trimming early makes the last pixels of a collapse jump.
- react-native-timer-picker repeats its lists even with `disableInfiniteScroll`: set `repeat*NumbersNTimes={1}` or wheels show "15" above "00".
- Timers derive from timestamps (`useNow`), never from counting ticks.
- `Dimmed` must sit inside `SwipeToDelete` (on the row content): dimming the whole swipe row shows its red underlay.
- Saving a workout twice (Update/Save as template re-links it) must stay idempotent: the stats triggers insert only missing ids (local migration 5). `active.test.ts` covers Update, Keep and Save as new.
- A tick is drawn by the Checkbox on the UI thread at once; the row follows on the next render. Set rows are memoised (`sameRow`) and each rest tag selects only its own countdown (`useRestAfter`), so a tick redraws one row, not the workout.
