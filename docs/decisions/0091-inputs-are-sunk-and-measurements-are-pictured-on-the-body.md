# 0091 — A number is typed into a well, and measurements are pictured on the app's own body

**Date:** 2026-12-30 · **Status:** accepted · **Changes:** 0074 (a value cell's fill), 0056 (the site pictures and pose outlines)

## Context
"the input doesn't look as an input clearly. i as a user thought it is loading." and "the self made measurement symbols/stick figures look bad, find something professional" (the user, on Measurements).
An empty cell was a lighter pill on a card with nothing in it, as a loading block is. On Dec 25 the user chose inputs without outlines at rest; that stands.

## Decision
- **A cell on a card is a well**: `colors.well`, the darker of the theme's `canvas` and `raised`, so it is sunk into the card in dark and light themes, while loading blocks stay lighter (`ui/cellFill`). On the bare page, darker still, a cell stays
  raised. A set row's cells were sunk already.
- **Empty, it shows a quiet 0** (0:00 for a length of time), `inkMuted`, which goes when typing starts. A dash stays where empty means "as elsewhere": a set not done, a rest left to the template. A text row of a card, which has no box, says "Add".
- **Tape sites are pictures of the 3D body** (Z-Anatomy and BodyParts3D, CC BY-SA 4.0 and 2.1 Japan, already in the app and credited): the part that is measured, close up, with the tape as a loop round it, cut from the shape itself.
  `scripts/body/site-pictures.py` makes them from `body.bin`. Each is a body shape and a tape shape the theme colours and the light on both, so every theme has its own. No open icon set has all ten sites.
- **Weight and height** have no tape: Material Symbols `monitor_weight` and `height` (Apache License 2.0).
- **Pose outlines** for progress photos are traced round the same body, from the front, the side and the back; the body has no head, so an oval stands for it.
