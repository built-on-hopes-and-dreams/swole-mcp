# 0044 — Every tab preloaded, its title over a skeleton

**Date:** 2026-12-17 · **Status:** accepted; superseded by 0074 (`TabHeader`) · **Builds on:** 0003, 0040, 0043 · **Supersedes:** 0043 on the skeleton (lazy tabs and `lazyPlaceholder`); 0042 on the skeleton's contents (the page frame and title blocks)

**No swipes, and only the open tab's skeleton pulses (0064).**

## Context
With lazy tabs (0043) a tab not visited yet was the tab view's `lazyPlaceholder`, a skeleton with
grey blocks where the title goes. The tab view swaps a lazy placeholder for the real page as soon
as a drag towards it starts, so on a first swipe the page was mounted mid-drag and the user saw
neither the title nor the skeleton. They asked for the title to be there when a tab first loads,
and for the skeleton to be preloaded in every tab.

## Decision
- **Preloaded.** The tabs are no longer `lazy`, so Expo Router's top tabs preload every tab at
  launch (their default).
- **Title, then content.** Each tab page draws its own `Screen` and `TabHeader` (the real title,
  kicker, sub-line and action) at once, and its content inside `ui/TabSkeleton`'s `TabBody`. Until
  the tab is first opened, `TabBody` shows a skeleton in place of the content; the content's hooks
  don't run until then. So preloading a tab costs its screen, its header (Dashboard's reads the
  profile) and a few views; Network's also sets up its pull-down refresh. The content draws a frame
  after the tab is first focused (so the switch itself paints first), and stays drawn. The tab
  selected at launch draws its content straight away, even when a screen opened from a
  notification covers it.
- **Shape.** Each tab's skeleton is laid out as its content is (0003): Dashboard's button, week strip
  and calendar; Library's three shelves of cards; Network's row of actions and two posts; a label
  and a list on Lifestyle and Progress. Lifestyle and Progress only list what's coming, so their
  skeleton is brief; it's there because the user asked for one in every tab.
- **Pulse.** One UI-thread pulse, run only for the skeletons beside the open tab
  (`besideOpenTab`), as in 0042.

## Consequences
- A swipe or tap always lands on the page's title over a skeleton, then the content, never a blank
  page.
- Every tab page splits into a light shell (screen, header, `TabBody`) and a content component.
- The Network page's own feed skeleton still shows after the tab's skeleton while the feed loads.
