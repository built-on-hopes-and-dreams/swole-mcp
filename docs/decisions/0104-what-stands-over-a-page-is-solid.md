# 0104 — What stands over a page is solid

**Date:** 2026-12-31 · **Status:** accepted · **Changes:** 0055's tray

## Context
The user on Log food with one food picked: "? what kind of ux is this". The food's chip and "121 kcal · 0 g protein" lay straight on the list, so neither could be read. `Screen`'s footer floats with nothing behind it, which is right for a button that is solid itself. The tray was the one footer with words of its own. Each food added a chip, so it also grew up the page, and "Add 1" didn't say what it does.

## Decision
- **`Screen` has two places at its foot.** `footer`: buttons alone, each solid, floating. `dock`: anything with words; a solid panel along the bottom edge that hides what scrolls under it. The page's end clears either by its height, and both ride on the keyboard.
- **The tray is a dock of one height.** One line, whether 1 or 15 foods wait: a lone food by its name with a cross, more by their count, and what they come to. A tap opens them in a sheet, each with its amount and a cross.
- **Its button says what happens:** "Log to Breakfast".
- **The phone check looks at pixels.** The phone's list of what is on the screen names a row that a solid bar hides just as it names one that shows. So `showsThrough` (scripts/device/phone.mjs) slides the page and compares the pixels behind the words that stood still: they may not change. `log-food.mjs` runs it with 1 and 15 foods and on a narrow phone with large text, and checks the bar's height, the list's end, and that a result can be reached with the keyboard open.

## Consequences
- The amount of a lone food shows in the sheet, not on the bar.
- Every other footer was looked at: buttons only, or a reason on a solid pill (SaveButton). They stay footers.
