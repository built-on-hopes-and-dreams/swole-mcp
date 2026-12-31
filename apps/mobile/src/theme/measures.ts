import { Platform } from 'react-native';
import type { ThemeSource } from '@swole/shared';

/** What the bundled themes have in common: fonts, spacing, type, effects and motion. A theme adds its name, scheme, colours and tint, and may change any of these. */
export const MEASURES = {
  // Android: family names from the expo-font plugin in app.json. iOS: PostScript names inside the font files.
  fonts: Platform.select({
    ios: { display: 'BigShoulders-Black', body: 'Barlow', mono: 'JetBrainsMono-Medium' },
    default: { display: 'Display', body: 'Body', mono: 'Mono' },
  }),
  space: { nest: 6, xxs: 2, xs: 4, sm: 8, md: 16, lg: 24, xl: 40, xxl: 64 },
  radius: { sm: 8, md: 12, lg: 28, field: 999, pill: 999 },
  effects: { gradientAngle: 115, glow: { sm: 8, md: 14, lg: 22 }, stroke: 1.5, hairline: 1, dash: { guide: '4 4' }, pillFill: 0.7, aura: { wash: 0.11, corner: 0.13, corners: 140, hint: { strength: 0.1, reach: 12 } }, typeBox: { fill: 0.12, border: 0.3, pressed: 0.24 }, glassBlur: 75, edgeShade: 0.8, elevation: { drop: 8, blur: 24 }, rail: 4, backdropBlur: 9, scrimOver: 0.5, focusDim: 0.78, held: 0.55, faded: 0.4, doneTint: { from: 0.22, to: 0.12 }, rowLift: { drop: 2, blur: 6 }, wash: 60 },
  type: { figure: { tracking: 0.02, leading: 1.2 }, boldLeading: 1.18, stat: 26, hero: 40, button: 17, caption: 12, kickerGlyph: 14, mark: 18, page: 32, title: 24, bar: 17, section: 21, heading: 18, cardValue: 22, detail: 14, ring: { size: 22, longSize: 17, longFrom: 7 } },
  size: {
    chart: 180,
    statsBeside: 140, chartSmall: 96, barMost: 44, rowTrend: { width: 56, height: 24 },
    hypnogram: 104,
    sitePicture: 72,
    photoTile: 132,
    dot: 6,
    line: 3,
    ring: 100,
    calendarDot: 4,
    dayMark: 11,
    checkSmall: 24,
    readRow: 28,
    readShare: 44,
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
} satisfies Omit<ThemeSource, 'id' | 'name' | 'scheme' | 'colors' | 'tint'>;

/** The effects of a dark theme whose accent is soft: less glow, and more of the accent's colours on the card a page opens on. */
export const MILD_LIGHT = { ...MEASURES.effects, aura: { ...MEASURES.effects.aura, wash: 0.14, corner: 0.2 }, glow: { sm: 6, md: 11, lg: 18 } };
