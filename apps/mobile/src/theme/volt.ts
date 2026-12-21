import { Platform } from 'react-native';
import { VOLT_COLORS, VOLT_TINT, defineTheme } from '@swole/shared';

/**
 * Bundled default theme (ADR 0032): Volt's shared colours (`@swole/shared` volt.ts) with the app's
 * fonts, spacing, type, effects and motion.
 */
export const volt = defineTheme({
  id: 'volt',
  name: 'Volt',
  // Colours shared with the API's pages; lines, outlines, tints and glow carry the accent (ADR 0038).
  tint: VOLT_TINT,
  colors: VOLT_COLORS,
  // Android: family names from the expo-font plugin in app.json. iOS: PostScript names inside the font files.
  fonts: Platform.select({
    ios: { display: 'BigShoulders-Black', body: 'Barlow', mono: 'JetBrainsMono-Medium' },
    default: { display: 'Display', body: 'Body', mono: 'Mono' },
  }),
  space: { xs: 4, sm: 8, md: 16, lg: 24, xl: 40, xxl: 64 },
  radius: { sm: 8, md: 16, pill: 999 },
  effects: { gradientAngle: 115, glow: { sm: 8, md: 14, lg: 22 }, stroke: 1.5, typeBox: { fill: 0.12, border: 0.3, pressed: 0.24 }, rail: 4, focusDim: 0.55, doneTint: { from: 0.04, to: 0.3 }, wash: 60, slash: { height: 14, strength: 0.5 } },
  type: { posterMin: 20, posterTracking: 0.02, posterLeading: 1.06, boldLeading: 1.18, stat: 26, hero: 40, kicker: { size: 12, tracking: 1.6 }, kickerGlyph: 14, mark: 18, caps: { size: 15, tracking: 0.8 } },
  size: { chart: 180, chartSmall: 96, hypnogram: 104, sitePicture: 96, photoTile: 132, dot: 6, line: 3 },
  motion: {
    fast: 110,
    base: 200,
    slow: 450,
    spring: { stiffness: 600, damping: 48, mass: 1 },
    pop: { stiffness: 520, damping: 14, mass: 0.6 },
    pressScale: 0.96,
  },
});
