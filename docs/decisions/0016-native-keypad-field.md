# 0016 — Keypad fields are native Android fields; the platform owns focus, highlight, selection and edits

**Date:** 2026-12-13 · **Status:** accepted; the iOS "falls back" wording is a platform branch under 0031 · Supersedes 0014 (controller-owned text and active field) and the field parts of 0015; keeps 0015's derived pad and spotlight and 0013's typing buffer

## Context
On the emulator the field highlight came after the selection, not with the tap. Every visible part of a keypad field went through JavaScript: React Native focuses a `TextInput` only from JS (`Pressability.onPress` → `focus()`, after the finger lifts), and our border was React state rendered after the controller activated the field. 0014 and 0015 fixed which field gets the keys by moving more state into a JS controller (text, selection, active field, a native-selection mirror with a settle window), which made the lag structural: nothing could appear before a JS round trip and a render.

## Options
| Option | Highlight on the tap | Select + overwrite | Scroll / swipe from a field | Cost |
|---|---|---|---|---|
| RN `TextInput` + `showSoftInputOnFocus={false}`, keys insert at the selection | No: focus is still JS-driven, border still React state | Only by mirroring the selection in JS (`onSelectionChange` + controlled `selection`), the state 0014 already had | RN's `ReactEditText` blocks the parent on touch-down | none |
| react-native-keyboard-controller `KeyboardExtender` | n/a: it adds a bar above the system keyboard, it can't replace it | system keyboard | | |
| Custom keyboard libraries (wix `react-native-keyboard-input`, `react-native-custom-keyboard-kit`) | They swap the IME view of an RN `TextInput`: same JS focus | | | unmaintained / old architecture only |
| **Small native Android field (local Expo module)** | **Yes: focusable in touch mode + state-list background, same frame** | **Yes: the EditText's own selection; keys edit it natively** | **Stock `EditText` doesn't hold the parent; a scroll cancels the tap** | one native module (Java/Kotlin), a dev-client rebuild |

## Decision
- `modules/keypad-field`: `KeypadEditText` (Java, a plain `EditText`) inside `KeypadFieldView` (classic Expo module view; the v2 API in `workout-alert` has no documented views).
  - A tap focuses it natively (focusable in touch mode). The border is the background's focused state. Select-all on focus, long-press and handles, caret on a second tap: all stock.
  - `showSoftInputOnFocus` off; focusing it also hides a system keyboard left up by a note.
  - Keys: the JS pad calls `press(key)`, posted to the main thread, applied to the focused field at its own selection by `KeyRules` (Java port of the old `applyKey`, JUnit-tested). Hardware keyboard and paste are filtered by `KeyRules.sanitize`.
  - `tapAt(x, y)` (from `BlurOutside`) blurs the focused field unless the tap landed on a keypad field, checked on the main thread after Android handled the tap.
  - Locked (done set) or disabled (card collapsed) fields can't take focus; locking the focused one blurs it.
- JS keeps only `ui/keypad/fields.ts`: which field Android reports focused, the pad state derived from it (0015's `PadState`, `PAD_SETTLE_MS`), and Next/Previous by `order` (skipping unreachable fields; Next on the last closes). No text, no selection.
- Saves: each native text change goes to `onType` (typing buffer, 0013). A field's `onCommit` runs when the pad closes or the field unmounts, not on each move between fields. Tick, delete and finish flush the buffer first, as before.
- iOS: no native field yet; `NumberCell` falls back to a system number keyboard (`TextInput`), saved on blur.

## Consequences
- Deleted: `ui/keypad/controller.ts`, `applyKey.ts` and their tests. The keypad no longer re-renders a cell per key; keys render nothing in React.
- Still one JS hop: the pad's slide, its label, the spotlight and the reveal scroll follow the native focus event. Next/Previous call `focus()` on the next field's view (main thread, in order with keys).
- A key's text reaches the typing buffer by a native event, a few ms after the edit. A tick or delete comes from a later touch, so its event arrives after the text change.
- Frame timing can't be asserted in unit tests; `KeyRulesTest` covers the edit rules and the render tests cover saves, pad and spotlight with a fake of the native field.
