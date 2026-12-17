# 0017 — Calm, glanceable UI

**Date:** 2026-12-13 · **Status:** superseded by 0032 · **Supersedes:** 0004

## Context
The poster look from 0004 (condensed all-caps display type, monospace all-caps labels, outlines on
everything, orange on many things) read as loud and cluttered mid-workout. Users glance at the
screen between sets; the screen should answer "what's next" at a glance and stay out of the way.

Sources: workout-app guidance (glanceable, big targets, dark UI, focused in-session view) —
https://madegooddesigns.com/fitness-app-design/, https://screensdesign.com/articles/workout-tracker-app-design-examples/;
declutter guidance (neutral base, one accent for the primary action, fewer lines) —
https://docs.appian.com/suite/help/22.3/sail/ux-avoiding-clutter.html,
https://uxdesign.cc/how-to-pick-colors-for-your-app-without-a-struggle-bc46c5e19574;
type sizes follow the Material 3 baseline scale (body 16/14, label 14/12, title 22/16).

## Decision
- **One typeface** (theme `body`), sentence case. `Display` is just large bold body type; no all-caps.
  Sizes from a short scale: 32 screen title, 24 sheet title / hero number, 18 button, 16 body,
  13 label.
- **Labels** are 13 px body type, muted, normal case and spacing. No monospace section markers.
- **Accent only for the one primary action** on a screen (End, Resume, Start, keypad Next, Save)
  and live state (a running timer). Data bars, active toggles and secondary buttons are neutral.
- **Fewer lines.** Group with space and a `surface` fill, not outlines. Borders stay only where
  they carry meaning (an empty checkbox, a focused field).
- Still themeable (0002): colours, glyphs and fonts come from the theme.

## Still avoid (from 0004)
Gradients, glassmorphism, glow, emoji icons, stock copy, identical card grids, decoration that
isn't from the theme.
