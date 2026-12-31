# 0098 — A workout is looked at before it starts, plans are on a calendar, and nothing is made up

**Date:** 2026-12-30 · **Status:** accepted · **Amends:** 0023 and 0059 (starter plans), 0025 (starting from Home), 0041 (the calendar's marks), 0071 (ready-made timers)

## Context
The user, on Home and routines: "i want proper icons/symbols", "remove those two labels entirely", "the calendar should also show the planned workout on that clicked day", "use better legend", "it looks like a long list of inputs", "calendar is better", "remove all dummy hardcoded fallback data ... i thought those were templates i created", "start workout ... should show preview before starting directly. this applies to any start workout", "the percentage labels are not properly aligned visually".

## Decision
- **One look before every start.** A template's page is the preview: each exercise with its sets as they will be today (`useTodaysPlan` builds them with what `start` itself uses, so a progression rule's targets are in them), Start in the footer. Home, a routine, its calendar and Home's calendar open it with the planned workout it is for. Nothing has started until Start. An empty workout has nothing to look at and starts at once. A test keeps it the only call of `actions.start` with a template.
- **One month of days** (`features/calendar/MonthDays`) for Home, a routine and every day picker: filled where something was done, a dashed outline where it is planned, crossed where it was missed. What else a day holds is drawn with the icon it has everywhere else, and said in words under the month for the day chosen. Home's calendar goes forward as far as something is planned.
- **A routine's days are on that calendar,** in place of the lists of what comes and what was.
- **Weekdays are given to templates,** a row of seven round days each (`ui/WeekDays`), in place of seven menus. (Superseded by 0101.)
- **No made-up content.** No starter templates, no ready-made timers: a list holds what the person made, or says there is nothing yet. The catalogues (exercises, foods) and defaults the app can't do without (meal slots) stay.
- **Rows about the person's own things carry an icon on a soft disc** (`NavRow badge`), and main buttons may carry one before their label.
- **The muscle web measures its words.** `radarLayout` puts every name and its share the same distance from its corner, mirrored left and right, and gives the web the room they leave.

## Consequences
- `useStart`, `starters`, `choices` and `TIMER_STARTERS` are gone. Tests and the phone rounds make their own templates and timers.
- Starting a planned workout takes one tap more.
