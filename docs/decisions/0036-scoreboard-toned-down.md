# 0036 — The scoreboard back, toned down

**Date:** 2026-12-17 · **Status:** accepted, partly superseded by 0076 (the slash is gone; the scoreboard is a card) and 0077 (volume and PRs in one row) · **Builds on:** 0032, 0033, 0034 · **Supersedes:** 0035's summary and its Tokens bullet (its header stays, tinted)

## Context
0035 replaced 0034's scoreboard with one quiet line of figures. The user preferred the
scoreboard: "the SUMMARY SECTION WAS BETTER BEFORE. NOW ITS BACK TO THE BORING SECRION", and "I DID
NOT TELL YOU TO DROP THE ENTIRE GRADIENT AND SLASH". What they disliked in 0034 was its strength:
"the gradient is extremely horrible, ans bright slant line is a pain in the eye. make the summary
section less dominating. and with that also adjust the header section to match the aesthetic".

## Decision
- **0034's scoreboard returns:** Progress big and lit, Volume and PRs with icons stacked beside
  it (`StatCell` exported again, with its `icon` and `lead`), the segmented exercise rail, the
  muscles row, the wash and the slash.
- **One tinted panel.** The header keeps 0035's place (surface up under the status bar, hairline,
  clock with its live dot) and gains a flat tint of `colors.wash` (lime at 8 %). The scoreboard's
  wash starts from the same tint and is gone by `effects.wash` (60 %) of its height, so header and
  scoreboard read as one panel fading down to the slash. The live dot glows at `sm`.
- **The slash is a mark, not a light.** `effects.slash` is 14 px tall; its line is
  `effects.stroke` wide, solid lime at `slash.strength` (0.5) on the left fading to nothing on the
  right, with no blur glow.
- **Less dominating.** `type.hero` 48 → 40 and its text glow `md` → `sm`; the panel's top and the
  rail use `space.sm`, the side stats `space.xs`; the rail stays 4 px (0034's 6 px is gone).
- **Rail.** Solid accent, as 0035 found (a 4 px gradient reads as a smear). Only the exercise in
  progress glows, at `sm`, once it has a set ticked; finished exercises no longer glow.
- **Tokens.** Back: `type.hero`, `effects.wash`, `effects.slash` (now `{ height, strength }`), the
  `textGlow` helper. New: `colors.wash`.
