# 0042 — Back as a text button, green done sets, tab skeletons and a sliding tab spotlight

**Date:** 2026-12-17 · **Status:** accepted, partly superseded by 0043 (the spotlight and skeleton read the tab view, not our pager) and by 0044 (the skeleton's contents); superseded by 0074 (Back and the page header) · **Builds on:** 0032, 0038, 0039 · **Supersedes:** 0040 on Back as a round icon button and on the done row's flat `success` tint; 0041 on an unopened tab sliding in empty and on the pane lighting only when a swipe settles; 0032 on the selected tab's accent pill

**The spotlight no longer follows a swipe (0064).**

## Context
The user asked that Back be a text button, and that a completed set's highlight be a green
gradient, deep at the checkbox and lighter toward the set number, with the checkbox green too.
Volt's `success` is cyan, and it also marks the all-sets badge, the timer's finished state and
settings toggles, which the user didn't ask to change. They then asked that a swiped-to tab show
at least a basic skeleton with a loading animation instead of a blank page, kept cheap; and that
the pane's highlight move with the swipe, as a gradient spotlight that only colours things (a
mask), not a blob of light.

## Decision
- **Back.** `ui/PageHeader` puts the kicker on the left of its first row and Back on the right as
  `ui/TextButton` ("Back" with the back arrow), where the brand row's Back stood before 0040. The
  rest of the header (optional lead, poster title, sub-line) is unchanged.
- **Done colour.** The theme gains `colors.done` and `colors.onDone` (source colours, so every
  theme sets them; Volt: green `#22D36B`, tick in near-black). A theme test checks the tick clears
  4.5:1 on `done` and the box 3:1 on `surface`.
- **Done row.** `effects.doneTint` becomes `{ from, to }`: the row is a left-to-right
  `linear-gradient` of `colors.done` from the `from` share under the set number to the `to` share
  at the checkbox (Volt: 0.04 to 0.3), with its corners rounded at `radius.sm`, as the checkbox's are. RN's own `backgroundImage`, nothing native.
- **Checkbox.** `ui/Checkbox` takes `tone` (`success` by default, or `done`). The set row's box is
  `done`, so a ticked set's box is solid green with a dark tick; settings toggles keep `success`.

- **Tab skeleton.** expo-router's headless tabs only hold a tab's screen once it has been opened,
  so `SwipeTabSlot` draws `ui/TabSkeleton` for a neighbour that has none yet: the page's frame
  (safe area, `Screen`'s padding), a title and sub-line and three cards in `colors.skeleton`. One
  Reanimated pulse for the whole page, on the UI thread (not one per block), running only while
  some of the page is on screen; the real page replaces it as the swipe settles.
- **Sliding spotlight.** `navigation/tabProgress` holds the pager's position as a shared value,
  fractional mid-swipe. `SwipeTabSlot` writes it from the pager's `onPageScroll` on the UI thread
  (an animated `PagerView` with one `useEvent` worklet for both `onPageScroll` and
  `onPageScrollStateChanged`, so a drag's first scroll is never missed) while a finger drags or the
  pager settles, and rounds it when the pager comes to rest. A tap or a link eases it (`motion.base`)
  to a neighbouring tab and moves it at once to one further away, so it doesn't light the tabs in
  between on the way. At mount it starts on the tab the app opened on. In `ui/ControlPane`, glyphs and labels are drawn muted, then each button lays a band of
  the accent over its face, one button wide with soft edges (`BAND_EDGE` 10%), seen only through
  the glyph's and label's shapes (`@react-native-masked-view/masked-view`). The band sits `(progress − index)` buttons across, so at rest it lights its own tab
  whole and mid-swipe it is shared between two. The raised Dashboard button lights by its accent
  fill, glow and onAccent glyph fading in with `litShare` (`navigation/tabs.ts`) instead of the
  mask. The accent pill behind a selected glyph is gone: the colour is the highlight. A pressed
  button still shows the `raised` pill.
- **Native.** `@react-native-masked-view/masked-view` 0.3.2 (Expo SDK 58's pinned version) is a
  native module: the next dev build needs a rebuild, together with `react-native-pager-view`.

## Consequences
- A new theme must pick `done` and `onDone`; `defineTheme`'s types and the contrast test require it.
- Only the set row and its checkbox use `done`; everything else marked complete stays `success`.
- The spotlight's colour follows the pager, not the router: mid-swipe the router still has the old
  tab until the pager settles.
- `PaneButton` needs its `index` and a `TabProgressProvider` above it (the tabs layout).
