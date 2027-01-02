# 0119 — Two more themes, Riptide and Matcha, each with a ground of its own

**Date:** 2027-01-02 · **Status:** proposed (branch claude/two-themes) · **Extends:** 0002, 0075, 0099

## Context
"can u add a dark theme oceanic charged energy drink gel theme (give a proper name)", "can u add a light macha theme".

## Decision
- **Riptide** (dark): blue-black water under glassy cards, an aqua that runs into electric blue for action, citrus for good news. The glow is the mild one (`MILD_LIGHT`): the charge is in the colour, not in haze over the page.
- **Matcha** (light): milky green under cream cards, leaf green for action. A finished set is teal and danger the red of adzuki, because a plain green and a plain red can't be told from a green accent by an eye without red or green cones. Atlas is sand and sea blue; nothing on Matcha's page is brown or blue but the kinds of set.
- **Both have a ground**, drawn by scripts from noise like Atlas's: `scripts/theme/riptide-ground.py` (light broken by waves, seen from below, with a few bubbles as in a gel) and `scripts/theme/matcha-ground.py` (milk swirled into whisked tea, with fine foam). Under 10 KB each. They hold every pixel within `RIPTIDE_GROUND_LIGHTEST` and `MATCHA_GROUND_DARKEST`, and `theme.test.ts` checks the words that lie on a page against those.
- No component knows either theme, and nobody's chosen theme changes.

## Consequences
The pictures are in the JavaScript's assets, so the themes can go out as an in-app update.
