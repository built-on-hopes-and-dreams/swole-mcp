# 0107 — The dashboard's numbers turn to a middle line, roll, on a card in the theme's colours

**Date:** 2026-12-31 · **Status:** accepted · **Changes:** 0067's stats card

## Context
The user on the stats card: "dont u think this will look better if the left column text is right aligned and right columns are left aligned, giving a visual boundary? … and we can have a gradient gemini style effect behind this card also", "a text scroll (like a jackpot display) animations when the numbers load or tabs change?", and on the day under the calendar: "the badge/buttons below the calender (food say complete sleep etc) arent needed".

## Decision
- **Two sides, one line.** The left numbers, their names and their moves end at a thin line down the middle, the right ones start there, with each name's icon next to the line. All four values are drawn at one size, the one at which the longest fits its side.
- **Sets in place of a distance of nothing.** Where neither these days nor the ones before went a distance, the fourth number is the sets.
- **The digits roll** (`ui/RollingFigure`, `ui/roll.ts`): each digit that changes in a column of its own, once round and on to the new one, landing from left to right within about half a second. The text is laid out as its final value from the first frame. A column's place only grows, so a new choice mid-roll goes on to the right digit. It rolls when the card is first drawn and when a number changes. With reduced motion it changes at once; a screen reader hears the final value.
- **The large numbers on top:** duration and volume, over workouts and distance ("duration and volume stay up. as those r large numbers").
- **A gradient on the card itself** (`Card aura`, `auraLook`): the theme's accent gradient and the colours on either side of it (`colors.aura`, derived), washed across the card's own surface and deepest in its two upper corners, with a hint of the same light at its edge. A first version was only light behind the card, and the user said "glow is too much, i also asked for a gradient card not only glow". How strong it is belongs to the theme (`effects.aura`), as bright accents wash out words sooner; a test holds the words over it to a contrast of 4.5 in every theme. The phone draws it once and keeps it, so it costs nothing while scrolling. Other cards keep their plain look (ADR 0074).
- **The day under the calendar lists workouts,** done and planned. Food, sleep and weigh-ins stay as marks in the month, with their key.
