# 0004 — No generic "AI-generated" UI

**Date:** 2026-12-12 · **Status:** superseded by 0017, which is superseded by 0032

## Decision
UI must look intentionally designed for this app, not like a default template.

## Avoid
- Purple/blue gradients, glassmorphism and glow by default; emoji as icons.
- Identical rounded cards in a grid with an icon, title and one-line blurb.
- Centered hero + three feature cards; generic stock copy ("Unlock your potential").
- Default system font everywhere, uniform spacing, everything centered.
- Decoration that isn't from the active theme.

## Do
- Start from the active theme's identity (type, glyphs, texture, motion).
- Clear hierarchy: one focal point per screen, varied sizes and density.
- Real content and data shapes in designs, not placeholders.
- Use the `frontend-design` plugin (enabled in `.claude/settings.json`) before building new screens.
