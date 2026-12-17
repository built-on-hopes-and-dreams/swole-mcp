import { Platform } from 'react-native';
import type { ThemeTokens } from '@swole/shared';

/**
 * Bundled default theme (ADR 0032): near-black with a cool cast, crisp white type, electric volt
 * for action and live state, cyan for done. Every colour clears WCAG AA on canvas, surface and raised.
 */
export const volt: ThemeTokens = {
  id: 'volt',
  name: 'Volt',
  colors: {
    canvas: '#08090B',
    surface: '#14171C',
    raised: '#1E2229',
    line: '#2C313A',
    edge: '#666F7E',
    ink: '#F4F7FB',
    inkMuted: '#939CAB',
    accent: '#CCFF00',
    accentEnd: '#8CFF2E',
    accentSoft: 'rgba(204,255,0,0.14)',
    wash: 'rgba(204,255,0,0.08)',
    glow: 'rgba(204,255,0,0.45)',
    onAccent: '#08090B',
    danger: '#FF6B78',
    success: '#2EE6FF',
    onSuccess: '#08090B',
    gold: '#FFD23F',
    silver: '#CFD8E3',
    bronze: '#F08A4B',
    skeleton: '#1A1D23',
    scrim: 'rgba(8,9,11,0.6)',
  },
  // Android: family names from the expo-font plugin in app.json. iOS: PostScript names inside the font files.
  fonts: Platform.select({
    ios: { display: 'BigShoulders-Black', body: 'Barlow', mono: 'JetBrainsMono-Medium' },
    default: { display: 'Display', body: 'Body', mono: 'Mono' },
  }),
  space: { xs: 4, sm: 8, md: 16, lg: 24, xl: 40, xxl: 64 },
  radius: { sm: 8, md: 16, pill: 999 },
  effects: { gradientAngle: 115, glow: { sm: 8, md: 14, lg: 22 }, stroke: 1.5, rail: 4, wash: 60, slash: { height: 14, strength: 0.5 } },
  type: { posterMin: 20, posterTracking: 0.02, posterLeading: 1.06, boldLeading: 1.18, stat: 26, hero: 40, kicker: { size: 12, tracking: 1.6 }, kickerGlyph: 14, caps: { size: 15, tracking: 0.8 } },
  motion: {
    fast: 110,
    base: 200,
    spring: { stiffness: 600, damping: 48, mass: 1 },
    pop: { stiffness: 520, damping: 14, mass: 0.6 },
    pressScale: 0.96,
  },
};
