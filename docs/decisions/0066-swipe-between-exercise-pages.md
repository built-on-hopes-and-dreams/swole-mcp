# 0066 — An exercise's three pages turn with a swipe

**Date:** 2026-12-23 · **Status:** accepted · **Builds on:** 0021, 0039, 0064

## Decision
On the exercise drawer a left or right swipe moves between About, stats and history; tapping their tabs still does, and the underline follows. `ui/pages/SwipePages` is a gesture-handler pan over a strip of pages, with no new package:
- It claims a drag after 16 sideways and gives it up after 16 up or down (a thumb's swipe slants). How far it went is counted from where the finger came down: the gesture's own count starts when it is claimed, and on a busy phone a quick swipe can arrive as one move, so a drag that starts on a photo or a card scrolls the page. The muscles box claims its own at 12, so it keeps its two-page swipe.
- It ignores touches that start within 24 of the screen's sides, which are Android's back gesture's.
- Each page is a scroll view of its own (`DrawerScroll` in a `scroll="pages"` drawer), so it keeps its place. A page draws when it is open or next to the open one, once the drawer has slid in, and stays drawn.
- The drawer still closes by dragging its header.

The app's main tabs don't swipe (0064). Other screens with text tabs (sign-in, a friend's profile, the QR screen, reports) are as they were.
