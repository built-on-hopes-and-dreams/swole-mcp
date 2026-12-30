# 0090 — A switch for what is on or off, a checkbox for what is ticked

**Date:** 2026-12-30 · **Status:** accepted · **Changes:** in 0073 and 0074, `ToggleRow`'s tick box; in 0042, "settings toggles keep `success`".

## Context
"wherever logically on off settings are there, i want them to be replaced with toggle switch. only where logically its a checklist or something, it remains checkbox" (the user).
One component, `ToggleRow`, stood for both, always with a tick box, and the progression editor put a bare `Checkbox` in a `SettingRow`.

## Decision
- **What the control does decides, not where it stands.** It turns something on or off, now or for what is being made: a switch, `ToggleRow`. It says
  a thing is done, or picks things out of a list: a checkbox, `CheckRow` or `Checkbox`.
- **Switches:** privacy and social notifications, Lifestyle's settings, reminders, the photo lock, Health Connect, what an agent may do (in the app and on the page where it is approved), sets that count, a routine's reminder,
  a stack that logs itself, a progression's Deload and Set scheme, Both sides in Measurements, the options while sharing, and "Also block" in a report.
- **Checkboxes:** a set in a workout, "Everything I ate is logged" (the day is finished), Lifts to follow, the exercises of a superset, and choices of several in a menu or as chips.
- **`ui/Switch` shows the state and nothing else.** The row is the one control, with the role `switch`. So the switch follows the saved value: a change that is refused (a permission the phone denies) never shows as made.
  A checkbox still draws its tick ahead of the save (`Checkbox`), for a set ticked mid-workout.
- On is the theme's `accent`, as other selected things are (ADR 0032); off is an outline in `edge`, so the two differ in shape and place, not only in colour.
- A setting locked here shows its switch, faded, with the lock beside it; while a setting can't be changed for a moment its switch is faded instead of gone.

## Consequences
- A new on/off setting takes `ToggleRow`, a new list to tick `CheckRow`. `SettingRow` holds value cells only.
