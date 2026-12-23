# 0065 — No text cut off, no field covered; the workout header in two rows

**Date:** 2026-12-23 · **Status:** accepted · **Builds on:** 0016, 0032, 0039 · **Supersedes:** 0045 on the workout header's one row and on the rest presets as one row of equal chips

## Context
App build 9 showed three faults of one kind: rest presets with their text broken over two lines and clipped, a footer standing over the field being typed in, and the session clock pushing against the timer button. Each screen had made its own guess about how much room its text or the keyboard needs.

## Decision
1. **Controls grow with their text.** A chip or button has a least height, not a fixed one, and its label is one line. Chips keep their own width; a row of them wraps or scrolls (`ChipRow`), and never shares out equal parts. Where a height must be fixed (a set row, a keypad key, a menu row the finger is tracked over), the text follows the phone's text size up to `FIXED_TEXT_MAX` and stops. `test/text-fit.test.mjs` reads every component for this.
2. **One keyboard path** (`ui/keyboard/covered.ts`): the system keyboard, followed frame by frame, and the app's number pad. A screen's footer rides on the keyboard, a drawer rises and then scrolls, a dialog sheet grows with it, and the focused field is scrolled clear of whatever is pinned below. No file listens to a keyboard by itself (`test/keyboard.test.mjs`).
3. **The workout header is two rows of one height.** Back, session clock, timer, End; then the name, the full width, ending in "…" when it is too long. The clock has the room the buttons leave and shrinks to fit it. `headerClock.render.test.tsx` works the widths out from the font for a 360-wide phone, up to a ten-hour session beside an hour's rest with large text. From an hour up the timer button leaves out "Rest" and thousandths; its sheet has them.
4. **A set is named in words** in titles and questions ("Warm-up set", "Set 2, left side": `setName`); its letter is for the set column.
