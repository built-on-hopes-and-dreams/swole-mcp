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
  space: { xxs: 2, xs: 4, sm: 8, md: 16, lg: 24, xl: 40, xxl: 64 },
  radius: { sm: 8, md: 16, lg: 22, field: 999, pill: 999 },
  effects: { gradientAngle: 115, glow: { sm: 8, md: 14, lg: 22 }, stroke: 1.5, hairline: 1, dash: { guide: '4 4' }, typeBox: { fill: 0.12, border: 0.3, pressed: 0.24 }, glassBlur: 75, footerShade: 0.8, elevation: { drop: 8, blur: 24 }, pageGlow: [{ color: 'accent', x: 0.05, y: 0, radius: 0.95, strength: 0.19 }, { color: 'cool', x: 1, y: 0.26, radius: 0.85, strength: 0.23 }, { color: 'accent', x: 0, y: 0.66, radius: 0.5, strength: 0.11 }], rail: 4, focusDim: 0.55, faded: 0.4, doneTint: { from: 0.04, to: 0.3 }, wash: 60, slash: { height: 14, strength: 0.5 } },
  type: { figure: { tracking: 0.02, leading: 1.2 }, boldLeading: 1.18, stat: 26, hero: 40, button: 17, caption: 12, kickerGlyph: 14, mark: 18, page: 32, title: 24, bar: 17, section: 21, heading: 18, cardValue: 28, detail: 14, ring: { size: 24, longSize: 18, longFrom: 7 } },
  size: {
    chart: 180,
    chartSmall: 96,
    hypnogram: 104,
    sitePicture: 96,
    photoTile: 132,
    dot: 6,
    line: 3,
    ring: 120,
    calendarDot: 4,
    checkSmall: 24,
    skeleton: { line: 32, dayBar: 36, row: 64, stat: 72, card: 96, list: 160, form: 200, sheet: 240, foodCard: 300, page: 320 },
    columns: { two: '45%', three: '33%', half: '50%', amount: '28%', title: '70%', short: '60%' },
    gate: { bar: 3, kicker: 12, row: 58, kickerWidth: '40%', titleWidth: '80%', lineWidth: '60%' },
    drawer: { xs: 0.7, sm: 0.72, md: 0.78, lg: 0.8, xl: 0.86 },
  },
  motion: {
    fast: 110,
    base: 200,
    slow: 450,
    spring: { stiffness: 600, damping: 48, mass: 1 },
    pop: { stiffness: 520, damping: 14, mass: 0.6 },
    pressScale: 0.96,
  },
});
