# 0038 — Lines and outlines carry the theme's accent

**Date:** 2026-12-17 · **Status:** accepted · **Builds on:** 0002, 0032

## Context
The user: "the grey border/gridlines dont match with the color. also do note this must be aligned
with the theming framework because we will be adding more colors later". Volt's `line` and `edge`
were neutral greys typed by hand; a theme with another accent would have kept them grey too.

## Decision
- A theme is written as a `ThemeSource` and turned into `ThemeTokens` by `defineTheme` (shared).
  The source does not write the colours that should carry the accent; `tint` says how much of the
  accent goes into each (`themeColors`):
  - `line` = `surface` with `tint.line` of the accent mixed in;
  - `edge` = the source's neutral outline grey with `tint.edge` of the accent mixed in;
  - `accentSoft`, `wash`, `glow` = the accent at `tint.soft`, `tint.wash`, `tint.glow` opacity.
- Mixing is per channel on #RRGGBB (`mixColor`, `withAlpha`); anything else, or a share outside
  0–1, throws.
- **Volt** (`VOLT_COLORS`, `VOLT_TINT`, now in shared so the API's sign-in page uses the same
  palette): line 0.12 and edge 0.15 over a slightly darker neutral (`#545C6A`). The hue changes,
  the weight does not: line about 1.36:1 on surface (was 1.38), edge about 4:1 on canvas (was 3.9).
  soft 0.14, wash 0.08, glow 0.45, as before.
- **Contrast guard.** A shared test builds every bundled theme and checks that `edge` clears 3:1
  and text colours clear 4.5:1 on canvas, surface and raised. A new theme is added to that list.
- **Remote themes (ADR 0002).** A theme the backend serves is a `ThemeSource` and is built on the
  device with `defineTheme`. A source that throws is not a theme: the app keeps the bundled or
  cached one, as 0002 already says for a theme that can't be used.
- Components keep reading `colors.line`, `colors.edge` and the rest; nothing in a component changes.
