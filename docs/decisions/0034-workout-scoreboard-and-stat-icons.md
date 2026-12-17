# 0034 — The active workout's scoreboard and stat icons

**Date:** 2026-12-17 · **Status:** accepted, toned down by 0036, which overrides its wash, slash, hero size and glow, spacing and rail fill · **Builds on:** 0032, 0033 · **Supersedes:** 0033's "Summary band" and "Section break"

## Context
0033's band fixed the grid, but the user found it flat: "i asked for a visual gap, i expected some
creativity", and asked where the icons were. Three equal columns made sets, volume and records
look equally important, and nothing on the panel said how far through the session they were.

## Decision
- **One number leads.** The summary is a scoreboard (`features/workout/WorkoutSummary`). Its left
  half, "Progress", shows sets ticked over every set planned, warm-ups and cool-downs included
  (they are part of getting through the session; the End sheet's "Sets" still counts only sets
  that count toward totals, which is why this one is called Progress). Ticked is at the theme's
  `type.hero` (48 px in Volt), lime with a text glow (`energy.textGlow`) once a set is ticked,
  the total beside it at `type.stat`, muted, on the same baseline. A screen reader hears it as a
  progress bar. The right half stacks the other stats (volume, records) as `StatCell`s parted by
  a hairline. Records turn accent once there is one, and the best medal sits beside the count.
- **Exercise rail.** Under the numbers, one segment per exercise in plan order, as wide as its
  share of the planned sets, filling with the accent gradient as its sets are ticked (its width
  animates, `motion.base`, so the rounded ends and glow keep their shape). The first exercise with sets left is in progress: its
  track lightens and its fill glows. A finished exercise keeps a small glow. Thickness is the
  theme's `effects.rail`. The rail is decoration; the progress bar above carries it for screen readers.
- **Depth.** The panel is `surface` with a lime wash (`accentSoft`) falling from the top, gone by
  `effects.wash` (70%) of its height, so the bottom edge meets the slash with no seam.
- **The slash.** The panel ends in a diagonal cut, full height at the left down to nothing at the
  right (`effects.slash.height`, 24 px), traced by a lime gradient line (`effects.slash.stroke`)
  over the same line blurred into a glow. It is the visual gap between the summary and the
  exercise list. The list's "Exercises" heading follows one margin below it, with a dumbbell
  icon and the exercise count.
- **Icons.** Stats and section headings carry a small glyph before their label (`Stat.icon`, at
  `type.kickerGlyph`, in the label's colour: muted for stats, accent for an accent heading):
  progress (`layers`), volume (`plate`), records (`trophy`), muscles (`muscle`), exercises
  (`dumbbell`). They are theme glyph slots like
  every other icon (ADR 0002), drawn in the Volt set's heavy 2.2 stroke. The library is kept and
  extended, not replaced: a stock icon set would not match Volt's weight or be themeable.
- **Tokens.** `type.hero`, `type.kickerGlyph`, `effects.rail`, `effects.wash` and
  `effects.slash` join the theme.

## Consequences
- The summary sits flush under the header hairline; the scroll view adds no top padding.
- `MuscleSummary` is shared, so its muscle glyph shows on recap, history and template too.
- `StatCell` takes an optional icon, so other screens can label their stats the same way when
  they are redone.
