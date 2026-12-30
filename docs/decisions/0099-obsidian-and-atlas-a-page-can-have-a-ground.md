# 0099 — Two more themes, Obsidian and Atlas, and a page can have a ground

**Date:** 2026-12-30 · **Status:** accepted · **Extends:** 0002, 0075, 0078

## Context
"add a blackish dark mode slate theme with shades of black. and a light mode beach, crumple paper etc, map like theme", "wherever needed overhaul the framework". Until now a theme was colours and measures over a plain canvas, which can't be paper.

## Decision
- **Obsidian** (dark): near-black under two charcoals, slate grey for action. What can be pressed or is lit is lighter, not brighter; the colours that carry a meaning are dusty.
- **Atlas** (light): sand under paper cards, brown ink, the sea for action, terracotta for danger.
- **A theme may have a `ground`,** a picture of what its page is made of, drawn by `ui/Ground` once behind the page in `Screen`, in the two pages with a header of their own (the running workout, the template editor) and in the little screen of the Themes page. It stands still while the page scrolls, so scrolling costs nothing more, and cards, fields, sheets and drawers stay plain and opaque over it. A theme without one draws nothing.
- **Atlas's ground is our own drawing:** `scripts/theme/atlas-ground.py` makes creased paper and contour lines from noise. It keeps every pixel lighter than `ATLAS_GROUND_DARKEST`, and `theme.test.ts` checks the words that lie on a page against that colour.
- Both pass every check the other themes do. Nobody's chosen theme changes.

## Consequences
A new theme with a paper, a fabric or a sky adds a picture and no component.
