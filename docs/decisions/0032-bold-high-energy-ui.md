# 0032 — Bold, high-energy UI ("Volt")

**Date:** 2026-12-17 · **Status:** accepted, partly superseded by 0042 (the selected tab's pill); superseded by 0074 (caps, poster titles, outlined controls) · **Supersedes:** 0017 (and 0004's "no glow, no gradients")

## Context
The user found the calm look from 0017 (warm cream on brown-black, one orange used on one button,
a single quiet typeface) "very Claude-like, boring, lacking energy" and asked for a restyle with
energy before they suggest layout changes. Layout and information structure stay as they are;
this decision is the visual identity only.

## Decision
- **Palette (theme `volt`, `apps/mobile/src/theme/volt.ts`).** Near-black with a cool cast
  (`canvas #08090B`, `surface`, a new `raised` step for keys, cells, chips and pressed rows),
  crisp white `ink`, cool grey `inkMuted`. One energy colour: electric volt `accent #CCFF00`,
  swept into `accentEnd` in a gradient. `success` (done sets) is cyan, so "go" and "done" never
  look alike. Medals keep gold, silver and bronze. Every text colour clears WCAG AA (4.5:1) on
  canvas, surface and raised. `line` stays a quiet divider between content; the outline of a
  control (chips, outlined buttons, checkboxes, choices, input underlines) is the new `edge`,
  at least 3:1 on canvas (WCAG 1.4.11).
- **Accent is for energy, not one button.** It marks the primary action, live state (a running
  workout or timer, an agent editing), selection (the current tab, active chips and toggles, the
  picked choice), progress and data (charts, muscle bars, sparklines), and the line over a screen
  title. Plain rows and secondary text stay neutral so the lit things stand out.
- **Gradient and glow.** Lit things share `ui/energy.ts`: `accentFill` (accent → accentEnd at
  the theme's `effects.gradientAngle`, 115°; pressed, it flattens to accentEnd) and `glow` (a
  `boxShadow` in the theme's `glow` colour at one of `effects.glow`'s sizes: sm 8 px for small
  marks, md 14 px for controls, tags and panels, lg 22 px for primary actions, sheets and a lifted
  row). Both are React Native's own styles (`backgroundImage`, `boxShadow`, new architecture), so
  nothing native is added. Used on primary buttons, the selected raised tab, the keypad's Next,
  progress fills, open sheets and pickers, notices, the hold ring, the running workout bar, a row
  being dragged and agent edits. Bold outlines are `effects.stroke` (1.5 px).
- **Charts.** The line chart draws a 3 px line in the gradient over a fill that fades from 28% of
  the accent under the line to nothing at the bottom, the selected point in a 14 px accentSoft
  halo. Sparklines are a 2 px accent line ending in a 3 px dot. Muscle bars are the gradient,
  fainter for less work.
- **Type (theme `type`).** Display (`ui/Text.tsx`) from `posterMin` (20 px) up is the poster
  face, Big Shoulders Black, in capitals, tracked 2% of the size, line height 1.06: screen and
  sheet titles, hero numbers, stat values, primary button labels (24 px, shrinking to 75% before a
  long label is cut). Below that it is Barlow Bold as written, line height 1.18. Figures that must
  keep their width (running clocks, keypad keys, duration wheels) ask for `tabular` and get Barlow
  Bold with tabular figures: Big Shoulders has none. `Caps` is the label of compact and outlined
  buttons and slides (Barlow Bold, 15 px, tracked 0.8, one line). `Kicker` is the 12 px bold-caps
  line over a title (tracked 1.6), in the accent or muted. Chip, tab and pane labels are bold
  whether picked or not, so nothing changes width when selected; the picked tab has a 3 px accent
  underline with the small glow. Body and labels stay Barlow in
  sentence case, so lists remain easy to read.
- **Shape.** `radius` sm 8 (keys, cells, chips, buttons), md 16 (cards, sheets, the top of
  drawers and dialogs), `pill` for tags, counts and indicators. Glyphs are drawn heavier (2.2 px
  strokes); the brand mark is a plate ring with a lightning bolt.
- **Motion and haptics.** Buttons (primary, outlined, compact), chips and icon actions spring
  down on touch and back with a little overshoot (`motion.pressScale`, `motion.pop`;
  `usePressed` on `AnimatedPressable`). Rows, keys and cells answer a press with colour alone
  (raised, or line on something already raised), so typing and scrolling stay quick; a row with
  no inset of its own (a feed card, a text button) dims to 70% instead. A solid compact button in
  ink or danger dims to 85%; lit things flatten their gradient. Timings are a touch quicker
  (`fast` 110 ms, `base` 200 ms). A new haptic kind `go` (Android Virtual_Key, iOS medium impact)
  fires on the primary action and on switching section in the control pane (adds to 0020).
  Reduced motion: presses don't move; their fill still changes (the gradient flattens, the
  outline lights), and agent effects stand still as before.
- **Agent edits (0030).** A changed part lights with the accentSoft tint, an accent outline and
  the glow, fading as before. "<agent> is editing" pills use the accent gradient; "<agent> edited"
  pills are outlined in the accent. The editing bar is 3 px with a gradient streak.

## Rules
- Still themeable (0002): every colour, face, radius, spring, glow size, gradient angle, stroke
  and type rule comes from the theme; components never hard-code them.
- Only one theme ships; the old Iron theme is gone.
- Changing `canvas` means changing `app.json`'s `backgroundColor` and splash colour too (a test
  checks it). That is a native change: the launch screen shows the new colour after
  `npm run android:local`. So is the notification accent colour in `app.json`.
- The agents' consent page (`apps/api/src/oauth/page.ts`) uses the same palette, gradient, glow
  sizes and caps. It loads no fonts, so its titles are the heaviest system sans in caps, not Big
  Shoulders.

## Still avoid (from 0004)
Purple/blue AI gradients, glassmorphism, emoji icons, stock copy, identical card grids,
decoration that isn't from the theme.
