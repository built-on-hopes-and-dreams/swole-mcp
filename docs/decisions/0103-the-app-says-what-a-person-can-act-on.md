# 0103 — The app says what a person can act on

**Date:** 2026-12-31 · **Status:** accepted · **Changes:** 0041 and 0047 (what waits to sync stood on Home), 0081 (why a save failed)

## Context
Over the calendar the user read "Swole's server is slow to answer", which squeezed the month to tiny print: "WHAT WILL USER DO WITH THIS INFO". Elsewhere a failed load ended in the raw error. The list of workouts had no icon where the calendar's had one, because a row could leave it out. One workout's day read "Thu, 31 Dec, 2026" in one place and "Thu, Dec 31" in another.

## Decision
- **Sync is not on Home.** It retries by itself, everything is on the phone. Whether all is backed up (photos and videos too), when that last was so, and a way to send it now are in Profile, Your data (`features/sync/Backup`). `PeriodHeader` takes nothing but its name and its arrows.
- **An interruption has something to do in it:** a change that was refused (Try again, Discard), an app too old to go on (Update).
- **One function says why something failed: `whyFailed` (ui/notice/notSaved).** The rule that refused it, or what to do now (connect, free up space, try again). What broke goes to the log. An error with words for the person is a `Said`. `ui/look.test.ts` fails on a screen that shows an error's own message.
- **A row says what it is.** `NavRow` takes a `badge` (a thing of theirs), a `glyph` (a place or an action), a tone, or `plain`, which says which of two it is: a `reading` or a `choice`. None of them doesn't compile.
- **An icon says which kind of the thing, not only what list this is.** An exercise wears what it is done with (`exerciseGlyph`, a table over every equipment id, so a new one without its icon doesn't compile): a bar, a dumbbell, a cable, a machine, yourself. A food wears its kind (`foodGlyph`): a supplement, a recipe, a food, one measured in ml, energy typed in. The same thing has the same icon in every list, ticked or tapped; inside a superset its letter is its mark. `ui/rowIcons.render.test.tsx` holds this.
- **An icon takes no room from the name.** A lift's best, its change and its line, and an exercise's history, medal and line, stand `below` the name instead of beside it.
- **Several figures of one thing are `facts`:** each under its own name, two to a line, never strung into a sentence. A PR row is the exercise, its medal, and its records so.
- **One way to write a date: `lib/dates`.** "Thu, 31 Dec", with the year when it is another one. A screen that formats its own fails the same test.
- **A session in an exercise's history opens its workout at that exercise** (`/workout/history/[id]?at=…`), its card at the top once every card has its height. It opens over the drawer, so Back returns to the history and then to the running workout.

## Consequences
- A sync that is stuck shows only to who looks in Your data. Its count and date make it findable; the errors stay in the log.
- The food catalogue lists drinks by weight and has no categories, so its drinks wear the food icon; only one of their own measured in ml wears the glass.
- A friend's own exercise is not in your library, so its row wears the common dumbbell.
