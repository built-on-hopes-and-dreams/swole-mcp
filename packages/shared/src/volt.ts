import type { ThemeSourceColors, ThemeTint } from './theme.ts';

/**
 * Volt's colours (ADR 0032, 0038), shared so the app's bundled theme and the API's web pages (the
 * agent sign-in page) use one palette: near-black with a cool cast, crisp white type, electric volt
 * for action and live state, cyan for done, green for a finished set. Every text colour clears WCAG AA on canvas, surface and
 * raised.
 */
export const VOLT_COLORS: ThemeSourceColors = {
  canvas: '#08090B',
  surface: '#181C22',
  raised: '#242932',
  panel: '#242932',
  // Neutral outline grey before the accent goes in (VOLT_TINT.edge).
  edge: '#5E6777',
  ink: '#F4F7FB',
  inkMuted: '#939CAB',
  accent: '#CCFF00',
  accentEnd: '#8CFF2E',
  over: '#3FA34D',
  onAccent: '#08090B',
  danger: '#FF6B78',
  success: '#2EE6FF',
  onSuccess: '#08090B',
  done: '#22D36B',
  onDone: '#08090B',
  gold: '#FFD23F',
  silver: '#CFD8E3',
  bronze: '#F08A4B',
  skeleton: '#20242B',
  light: '#F4F7FB',
  shade: 'rgba(0,0,0,0.55)',
  scrim: 'rgba(8,9,11,0.3)',
  // Warm before, cool after; the two sides a blue and violet pair; technique sets hot (ADR 0039).
  setType: {
    warmup: '#FFB020',
    main: '#F4F7FB',
    left: '#5AA9FF',
    right: '#B394FF',
    drop: '#FF62C0',
    failure: '#FF5A4E',
    cooldown: '#4BE08A',
  },
  // Told apart at a glance and by colour-blind eyes next to the letter each carries.
  superset: ['#2FD3C6', '#FF9A4D', '#C9A6FF', '#FFD84D', '#6FB4FF', '#FF8AD8'],
  // Cool and deep for sleep, warm for waking (lifestyle 2.10 hypnogram).
  sleepStage: { awake: '#FFB020', light: '#5AA9FF', deep: '#3D5AFE', rem: '#B394FF', asleep: '#7FB2FF', out_of_bed: '#939CAB' },
};

/**
 * How much of the accent goes into Volt's derived colours. Line and edge keep the contrast the old
 * greys had (line about 1.4:1 on surface, edge about 4:1 on canvas), so they change hue, not weight.
 */
export const VOLT_TINT: ThemeTint = { line: 0.12, edge: 0.15, soft: 0.14, wash: 0.08, glow: 0.45, glass: 0.1, glassEdge: 0.16, topLight: 0.09 };
