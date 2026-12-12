# 0003 — Zero-lag navigation, skeletons everywhere

**Date:** 2026-12-12 · **Status:** accepted

## Decision
- Navigation is instant: a screen transition never waits on network, storage or other async work.
- Screens render immediately with cached data or a loading skeleton, then fill in when data arrives.
- All data fetching is async and non-blocking; no spinners blocking a whole screen, no `await` before `navigate()`.
- Every async surface has a theme-aware skeleton matching its final layout (no layout jump).
- Heavy work stays off the JS thread during transitions (defer until after the transition; animations on the UI thread).
