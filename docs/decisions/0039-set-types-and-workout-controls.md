# 0039 — Set types in colour, one set button, and the workout's controls

**Date:** 2026-12-17 · **Status:** accepted, partly superseded by 0040 (the set box is plain again; Add set is full width) and 0045 (choice rows are compact, one small radio) · **Builds on:** 0015, 0016, 0020, 0029, 0032, 0037, 0038

## Context
The user's ten layout points for the active workout: a quieter Add set, done values that look done
but not disabled, the set type as a dropdown, a colour for each set type that shows even when
done, the set number and rest as one button with a hold-and-drag type menu (haptics and a visible
light), tooltips above their buttons, a pad with Done and Next swapped and arrows that move between
sets, a gentler dim while typing, every sheet behaving like the add-exercise drawer, who sees the
workout chosen in the end-workout sheet as radio tiles with icons, and exercise-search tags that
don't fill the screen.

## Decision
- **Set-type colours** are theme colours (`colors.setType`, in `VOLT_COLORS`), checked by the
  bundled-theme contrast test. A set's box is its type's colour at the theme's `effects.typeBox`
  shares (fill, border, pressed), done or not. `ui/SetMark` draws a type as a small coloured box
  with its letter (`setTypeMark`: the type's letter, or a 1 for a working set) in menus and pickers.
- **One set button.** The set box holds the number or letter and, under it, the rest after the set
  with a thin bar for a running rest (`RestBar`, on the UI thread): like every countdown (0037) it
  fills when the rest starts and then empties; shown again mid-rest it starts at what is left, and
  it runs with reduced motion on, since it is information. A tap opens the set's options; the
  separate tappable rest tag is gone (rest is edited in the options sheet). Holding the set box opens
  the type menu, so a swipe to delete starts from the rest of the row, not the box.
- **Hold-and-drag menu** (`ui/holdmenu/HoldMenu`, a shared control): hold the trigger 250 ms, a
  menu springs open beside it with the current choice level with the finger; sliding lights each
  row in its colour with a haptic click; letting go on a row chooses it; letting go elsewhere
  leaves it open to tap. Screen readers get one action per item. Haptics (adds to 0020): `card` as the
  menu opens, `slot` per row under the finger, `tick` on the choice.
- **Top layer** (`ui/float/FloatHost`, outermost in the root layout): tooltips and hold menus draw
  there, so nothing clips them. Tooltips sit above their control, kept inside the screen's sides and below the status bar (a
  control at the very top pushes its tooltip down only that far); one clicks (`card`) as it shows.
- **Set type in the options sheet** is a `SelectField` dropdown; `PickerOption.mark` puts each
  type's coloured mark in the list and on the field.
- **Add set** is an outline pill (`edge`, the outlined-control colour), below the sets.
- **Done values** keep full ink; only the field's fill drops. The row's done tint shows it is done.
  A working set's colour is the theme's ink: it is the plain set, so it gets no hue of its own.
- **Pad:** the big key is Done, the bar's text key is Next. Next goes to the next field and on into
  the next set; the arrows go to the same column in the previous or next set that can take focus
  (`keypad.moveSet`; a set with fewer columns takes its last), and stay at the first or last set.
- **Spotlight dim** is a theme token, `effects.focusDim` (Volt 0.55, was 0.28).
- **Every bottom sheet moves the same way** (`ui/sheet/sheetMotion`): route drawers and every
  `DialogHost` sheet slide up, follow a drag on the grab bar, close when dragged past a quarter of
  their height or flicked, on a tap outside, and on Android back. A sheet already closing can't be
  caught by a drag. A sheet that can't be dismissed keeps the grab bar for the look; its drag is off.
- **Who sees the workout** is chosen in the end-workout sheet, not in the workout's body.
  `AudienceChoice` is radio tiles (`ChoiceGroup`, which now takes a glyph, a tag and a radio mark):
  Only me (lock), Friends (two lifters), Everyone (globe) where the account may share with
  everyone, each with a plain line on who can see it. A workout on `default` shows the account's
  Workouts setting chosen (its "Your default" tag was removed on 2026-12-27: the user didn't want it); there is no "Default" tile. The recap uses the
  same tiles. The end sheet reads the privacy settings live (`lib/useLiveValue`), so settings that
  load after it opened still pick the default tile.
- **Exercise search:** filters sit on one line and applied/suggested tags on one more, each
  scrolling sideways (`ui/ChipRow`).

Update (2026-12-26): the rest bar under a set was removed at the user's request; a running rest under a
set shows its countdown only.
