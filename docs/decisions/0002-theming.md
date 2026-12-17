# 0002 — Theming is a first-class, extensible system

**Date:** 2026-12-12 · **Status:** accepted

## Decision
- Every UI element reads its look from a `ThemeProvider` (via a hook). No hard-coded colors, fonts, radii, icons, illustrations or sounds in components.
- A theme is more than colors: tokens (color, typography, spacing, radius, motion) **plus** assets (glyph/icon set, illustrations, backgrounds, decorations, optional sounds/haptics). Example themes: default, samurai (ninja glyphs), halloween.
- Themes are open-ended: adding a theme must not require touching components.
- Themes can be time-boxed (seasonal/event themes with `startsAt`/`endsAt`) and are delivered from the backend.
- Theme browsing/selection lives in its own Themes screen.
- The theme contract (TS type + schema) lives in `packages/shared`; the API serves theme manifests; assets come from Supabase Storage.

## Rules
- A bundled default theme always ships in the app; remote themes are cached locally and never block render (fall back to default/cached).
- Themes are written as a `ThemeSource` and built with `defineTheme`; lines, outlines, tints and glow are worked out from the accent (ADR 0038).
- Components get semantic tokens (`surface`, `accent`, `glyph.rest`) — never raw palette names.
