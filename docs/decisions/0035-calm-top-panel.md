# 0035 — The active workout's top panel

**Date:** 2026-12-17 · **Status:** summary superseded by 0036 (the header stays) · **Builds on:** 0032, 0033 · **Supersedes:** 0034's scoreboard (hero number, lime wash, slash, rail glow); keeps its glyph slots

## Context
The user found 0034's scoreboard too loud: "the gradient is extremely horrible, and bright slant
line is a pain in the eye. make the summary section less dominating", and asked for the header to
match. Lime is the accent, not a fill: the cards are what the screen is about.

## Decision
- **One top panel.** The header and the summary share the `surface` fill, which runs up under
  the status bar, parted by a hairline; the panel ends in a hairline against the canvas the cards
  sit on. No gradient, no slash, no glow. The header stays put and the summary scrolls with the
  cards, so the panel reads as one only at the top of the list; scrolled, the header keeps its
  hairline.
- **Header.** Back, the session clock at `type.stat` in tabular figures with a small accent dot
  after it (the session is live), the rest timer, End; the workout's name under the clock, both on
  0033's title line.
- **Summary.** One line of figures, each an icon at `type.kickerGlyph`, the value in bold body
  type and, where the value carries no unit, a muted word: progress (sets ticked over all planned, warm-ups included), volume,
  records with the best medal after them. Progress and records turn accent once they have
  something in them. Under it a thin rail (`effects.rail`, 4 px): one segment per exercise,
  filled in solid accent as its sets are ticked (not 0032's gradient: a 4 px line reads as a
  smear), the exercise in progress on a lighter track.
  Then the muscles row, folded.
- **Section break.** The "Exercises" heading (dumbbell icon, count) sits one margin under the panel.
- **Tokens.** `type.hero`, `effects.wash`, `effects.slash` and the text glow helper are gone;
  `type.kickerGlyph` and `effects.rail` stay. `StatCell` loses 0034's icon and its lead mark, which
  nothing uses now, and is private to `StatStrip`.
