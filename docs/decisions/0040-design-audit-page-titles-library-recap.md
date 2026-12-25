# 0040 — Design audit, page titles, the Library shelves, grouped muscles and the recap scoreboard

**Date:** 2026-12-17 · **Status:** accepted, partly superseded by 0042 (Back as a text button, green done rows) and 0045 (finished workouts move to Progress; feed posts are covers); superseded by 0074 (page titles) and 0076 (the slash) · **Builds on:** 0018, 0023, 0025, 0030, 0032, 0034, 0036 · **Supersedes:** 0039 on the set box's coloured frame and fill and on Add set as a pill

## Context
The user asked for: an audit of the active workout screen and its sheets; the app's "Swole" header
gone, with each page's own title in its place for more room; a Library of three sections
(Exercises, Templates, Routines), each a sideways row of cards like a shop with a See all, cards
opening the item; an exercise's muscles grouped like the workout summary; the finished-workout
screen given the same look and made "visually intelligent". They also asked that the set number
keep the plain look it had (only its function was to change in 0039) and that Add set stay full
width.

## Decision
- **Set box and Add set.** The set number is a plain button again (no coloured frame or fill), the
  number or letter still in its type's colour. Add set is a full-width outline button (`edge`), a
  row tall. `effects.typeBox` stays for `ui/SetMark` and the hold menu's rows.
- **Sheets** open with `ui/SheetTitle`: a glyph and a kicker in the accent (what the sheet is about)
  over the title, with an optional mark before it and a value at its right. Used by set options, a
  set's performance, both timer sheets and End workout.
- **Done rows** are tinted with `colors.success` at the theme's new `effects.doneTint`, not a
  hand-written hex alpha.
- **Page titles.** The brand row is gone from the app's pages. A tab page starts with
  `ui/TabHeader` (its title, an optional kicker, and its action on the right: Home's avatar); a
  pushed page's `ui/PageHeader` puts Back (a round icon button) and the kicker on its first row. A
  workout's recap, which has no Back and ends with Continue or Home, uses `TabHeader` too. The
  brand stays on sign-in, onboarding and the profile gate, which are not pages of the app.
- **Library** (`features/library`): `Shelf` (a logo tile, the name and count, See all, then a row
  of cards that scrolls under the page's edges) for Exercises, Templates and Routines. Exercise
  cards show the catalogue photo over a dumbbell plate (an exercise of your own has no photo; the
  plate also shows while a photo loads or offline), the exercises you last trained or changed
  first, newest first, so a change an agent makes shows on the shelf; then favourites; then the
  rest (`picks.ts`, 12 cards). Template cards: size, name, the
  exercises in it, when last trained; an unsaved edit comes first, outlined in the accent; with no
  templates the starters show. Routine cards: state, name, what's next, done of all as a bar. Each
  shelf ends with a card that makes a new one. Cards are `AgentRow`s and the shelves show
  `AgentAdding`, so an agent's change through MCP glows on its card as it syncs. Finished workouts
  stay one row under the shelves. New glyph slots: `template`, `calendar`.
- **Exercise muscles.** `MuscleSummary` also takes an exercise's muscle shares (`muscles`); the
  exercise screen shows the same box as the workout summary, groups with their share of the whole
  and their muscles inside.
- **Recap.** The finished workout uses the scoreboard's frame (`ScorePanel`, the wash and the
  slash, with the cards' top corners) and its exercise rail (`finished`: nothing in progress). The headline number shows how it moved against the last finished workout of the same
  template (`recap.ts`). Beside it: time, one more stat, PRs with the best medal. Then the heaviest
  set and the muscle worked hardest side by side, the medals, and each exercise's sets, volume and
  medal with a bar for its sets against the busiest exercise (a saved workout keeps only done sets). Blocks drop in one by one on a
  fresh finish, timed from the theme's motion.

## Consequences
- The comparison needs a template; a blank workout shows no change line.
- Catalogue photos on the Library shelf are fetched when the shelf shows them (cached on disk by
  expo-image), where 0028 fetched one only when an exercise was opened.
