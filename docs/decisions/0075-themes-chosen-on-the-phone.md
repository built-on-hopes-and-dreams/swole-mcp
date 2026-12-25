# 0075 — Themes chosen on the phone: Volt and Slate

**Date:** 2026-12-25 · **Status:** accepted · Builds on 0002 (theme contract), 0032 (Volt), 0038 (accent in derived colours), 0074 (one look)

## Context
The user: "can you add a themes view. keep the current green theme, and add another light mode slate theme. make the themes selector pretty with preview colors."

## Decision
- **A theme is one set of values.** Its colours and tint live in `packages/shared/src/<id>.ts`; `apps/mobile/src/theme/<id>.ts` adds its name and `scheme` (`dark` or `light`) to the
  measures all bundled themes share (`theme/measures.ts`), and may change any of them. `THEMES` in `ThemeProvider.tsx` lists them. A third theme is one more set, with nothing to change in a screen.
- **Slate** is light: white cards on pale blue-grey, slate blue for action. `theme.test.ts` holds every bundled theme to the same contrast: text 4.5:1 on canvas, surface and raised, outlines and medals 3:1,
  a filled button's words 4.5:1 at both ends of its gradient.
- **What was dark by habit now follows the theme:** `scheme` sets the icons of the phone's bars (the native module `system-bars`), the system's dialogs, the wheels and how glass blurs; `colors.light` is the light from above on glass and cards;
  shadows use `shade`, never `scrim`; what opens over the app is `panel`; what is past a target is `over`. Slate's scrim is pale, so the words that stay above it are readable.
- **A QR code is dark on light in every theme**; many cameras can't read the reverse.
- **The choice stays on the phone** (`theme/chosen.ts`, the key-value store, read before the first frame), not in the account: it needs no database change, works signed out, and two phones may differ.
- **The preview is the theme.** `ThemeCard` draws a small Home inside `Themed`, with the app's own looks, so it reads the values it shows.

## Consequences
- The launch picture is drawn by the phone before the app runs, from one fixed colour (`app.json`), so it stays black in Slate.
- The API's sign-in page for agents keeps Volt: it doesn't know the phone's choice.
- Rejected: following the phone's own light or dark setting (not asked for; it can be a third choice later); a theme per account (a column, a migration and a flash while it loads).
