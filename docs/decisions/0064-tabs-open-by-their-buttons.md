# 0064 — Tabs open by their buttons, and an up or down drag is always the page's

**Date:** 2026-12-23 · **Status:** accepted · **Supersedes:** 0041 and 0043 on swiping between tabs, 0042 on the spotlight following a swipe, 0044 on which skeletons pulse, 0045 on nested swipes

## Context
In Library an up or down drag that started on a card didn't scroll the page. A shelf sat in a native wrapper (`nested-swipe`) that held every touch on it back from the swipeable tabs' pager and handed it over once it saw which way the drag went. The user also asked for swiping between tabs to go, because it caused missed scrolls.

The likely cause, read from the code and not seen on a phone: the pager draws its pages with Compose, which treats a touch that is held back and then released in the same move as taken by someone else, and cancels it for everything in the page, the page's own scroll included.

## Decision
- The tabs are Expo Router's top tabs with `swipeEnabled: false`. A tab opens by its button, Back or a link. The tap's slide, the spotlight and the page titles look as they did.
- `nested-swipe`, and the code that turned a shelf's end into a tab change, are gone. A shelf is a plain sideways `ScrollView` in the page's: Android gives a drag to the one it moves along.
- A tab's skeleton pulses only while that tab is open and drawing; the neighbours' no longer do.
- Any sideways pan of ours must give way to an upright drag (`failOffsetY`) or start only after a hold. `test/swipes.test.mjs` checks each one.
