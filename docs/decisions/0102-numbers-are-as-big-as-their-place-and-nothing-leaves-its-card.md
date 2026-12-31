# 0102 — Numbers are as big as their place, and nothing leaves its card

**Date:** 2026-12-31 · **Status:** accepted · **Changes:** 0032's large card values, for Lifestyle and the feed

## Context
The user on Lifestyle, on a phone 360 dp wide: "such huge textx everywhere is making it horrible. why was this let through". "up to 5 h 10 min" stood at the size of a number, in a row that could not wrap, and pushed the night's hours past the card. "at least" stood before every nutrient. Each card ended in a button as wide as itself. A water target could not be met there without a trip to Profile. Two weigh-ins, 68 then 80 kg, read "80 kg, trend 69.1 kg": right (the trend moves a tenth of the way each day), and no help to anyone.

## Decision
- **One part sets a value: `ui/Amount`.** The figure is large, its unit and its qualifier ("up to", "at least") are small words beside it, and the line wraps. A card's own value is `CardAmount`.
- **Order of sizes in a card:** its title, one value at `type.cardValue` (22), the rest as labels. The food ring is 100 dp.
- **Uncertainty is said once.** The totals are plain numbers, and one line under them says that some foods don’t list every nutrient. No sign stands for it that a person would have to work out.
- **What a card does is a chip in its title** (Log food, Weigh in, Check in). Water is logged from its card, and the size of a glass is asked for there the first time.
- **A trend shows once there is one:** from the fourth day with a weigh-in, when a weekly rate can be told.
- **The phone check measures it.** `scripts/device/tabs.mjs` fills a day with long values and goes through the five tabs at 360 dp, and at 320 dp with large text. A word that runs out of what holds it, or off the screen, fails the round. Only what slides sideways may.

## Consequences
- The feed's titles and the lift chart's value are smaller too, since they share the size.
- The rounds ran at 412 dp only, and looked for words cut in a sheet, never for words leaving a card on a tab. That is why this got through.
