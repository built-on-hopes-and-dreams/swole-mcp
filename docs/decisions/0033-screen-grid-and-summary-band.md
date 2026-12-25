# 0033 — Screen grid and the active workout's summary band

**Date:** 2026-12-17 · **Status:** accepted; its Summary band and Section break are superseded by 0034; superseded by 0074 (outlined rows and boxes, muted caps labels) · **Builds on:** 0032 · **Supersedes:** 0032's "labels stay in sentence case" for stat labels and the muscles box title

## Context
The user found the active workout's summary "doesn't look good. the layout, alignment, visual grid
is horrible. and there is no visual separation between that summary section and the actual workout
cards". The totals and the muscles box sat in two padded boxes, their text on a third left edge
that matched nothing else, with the same gap above and below as between any two blocks.

## Decision
- **One margin line.** Text and full-width buttons start on the screen margin (`space.md`,
  16 px): section headings, the summary's text, the Add exercise buttons. A leading icon (the
  back chevron, the cards' info glyph) has its 20 px glyph box start on the margin; the mark drawn
  inside sits a few pixels in. Titles beside a leading icon (the session time and name, card
  titles) start on a second line: a `space.sm` inset, the cards' 36 px icon column (`INDEX_W`),
  then the cards' row gap (`ROW_GAP`), 52 px. The active workout's header copies a card row's
  left side to get there.
- **Hairlines.** `line`, 1 px, parts content: under the header, around the summary band, between
  its columns and rows, and between the exercise cards.
- **Stats.** One cell for every row of stats (`ui/StatStrip`'s `StatCell`): its label a muted
  `Kicker`, its value in the poster face at the theme's `type.stat` (26 px). The value's line has
  a fixed height (`displayLineHeight`) with the value at its foot, so values in a row share one
  bottom line. A long value shrinks to fit, to 75% at most (as 0032's buttons). A value shrunk to
  fit keeps the line's height, so its baseline may sit a pixel or
  two off its neighbours'; check on a device. A lead mark (a medal) is centred on that line. A screen
  reader hears a cell as one item: label, value, lead mark.
- **Summary band** (`features/workout/WorkoutSummary`). A filled band (`surface`) edge to edge,
  closed by hairlines, against the unfilled exercise rows below. Inside: the totals in equal
  columns (a third of the screen each) parted by hairlines, each column's text one margin in from
  its edge; a hairline across; then the muscles row, unframed (`MuscleSummary framed={false}`), its
  title on the margin. The muscles row shows its header at once and works out the sums only once
  the slide-in ends (`ready`, ADR 0003); its chevron shows when it can open.
- **Section break.** On the active workout, the exercise list starts two margins (32 px) below the
  band, under its own accent `Kicker` ("Exercises"), so the list reads as a new part of the screen,
  not a fourth box. The block under the list (Add exercise, options) keeps its spacing for now.
- **Labels.** Stat labels and `MuscleSummary`'s title are muted one-line `Kicker`s, so the band's
  labels all match. The active workout's "Exercises" heading is an accent `Kicker`. Until it can
  open, the muscles row's header is disabled and says so to screen readers.

## Consequences
- `StatCell` and `MuscleSummary` are shared, so stat labels on every screen (home, exercise,
  routine, history, recap, template, the End sheet) and the muscles box title on recap, history
  and template take the kicker style too. Those screens' other headings and labels are unchanged
  until the user asks for them, so on some (home's "Last 7 days", history's and recap's headline
  label) a sentence-case label now sits over caps stat labels.
- Other screens keep their own layouts until the user asks for them; they follow this grid when
  they are redone.
