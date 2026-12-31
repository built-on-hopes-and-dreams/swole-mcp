# 0106 — The tabs are a floating pill that goes with the page

**Date:** 2026-12-31 · **Status:** accepted · **Replaces:** 0018's control pane, 0042's sliding spotlight, the bar in 0043

## Context
The user, on Dashboard: "i m clicking dashboard button here but library button started getting highlighted (i m already in dashboard)", and: "i want the lower tab to be redsigned: a floating glass pill which hides down when scrolling down, snd appears when scrolling up or at the top … no special dashboard button popping up."

The light followed the tab view's `position`, the place its pages have slid to. That value is driven on the native side, and JavaScript's copy of it stays where it was; when a press drew the button anew, its light could start from that old place. What is open and what is lit were two facts.

## Decision
- **What is lit is the navigator's `state.index`** and nothing else. The capsule behind it glides there when that changes.
- **Five equal buttons on one `Glass` pill**, with more of the surface in it than a header's (`effects.pillFill`), so the names read over any page. No raised button.
- **It goes down after 28 px down the page and comes back after 10 px up**, counted from where the page turned, so a resting finger moves nothing. It stands at the top of a page, on a page with under 96 px to scroll, in another tab, after a page or a sheet over it, and once the keyboard closes. With a screen reader or reduced motion it never goes. All on the UI thread (`ui/pill/hide.ts`, `pill.ts`).
- **One place hears the page:** `TabScrollView`, which `Screen` uses inside a tab. Pages do nothing for it.
- **What stands on the pill** (a running workout, an update, an Undo) goes down with it into its place and stays in view (`useOnPill`).
- **A tap on the open tab goes to the top** of its page, and nothing else.
- **It is drawn beside the pages, not by the navigator,** because Android blurs only a view that isn't the blurred one's child. The navigator's bar hands over its state.
- **Up close, the 3D body stays whole.** A tap on a muscle used to centre the view on the finger, so a thigh left two legs at the side of the card. The view now comes in at that height with the body in the middle and both hands in the frame, "Whole body" goes back, and a finger that lands to stop a moving page chooses nothing.

## Consequences
- Pages end above the pill as before; while it is away they use its place.
- `@react-native-masked-view/masked-view` has no user left. It stays in `package.json` until the next app build, since taking native code out changes what an update can be sent to.
- `scripts/device/tab-pill.mjs` checks all of this on a phone, with the swipe bar and with three buttons.

## Later
- 2026-12-31, from a review: only the open tab's page moves the pill (the others stay in memory, and one left in full swing goes on scrolling). A slide's first and last frame go through the layout tree (`wayDown`): the frames between are written straight to the view, which a tap isn't measured against and which a drawing that was under way can undo, so that a pill that had come back stood away on the screen.
