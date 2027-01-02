import type { ThemeSourceColors, ThemeTint } from './theme.ts';

/**
 * Matcha's colours: a bowl of matcha latte. Milky green under cream cards, deep leaf green ink, whisked matcha for action,
 * teal for a finished set so that it stands apart from the accent, and the red of adzuki for danger. A light theme.
 */
export const MATCHA_COLORS: ThemeSourceColors = {
  canvas: '#DFE9C6',
  surface: '#FBFAEF',
  raised: '#CFDBB3',
  panel: '#FDFCF4',
  edge: '#6F7F57',
  ink: '#1F2C18',
  inkMuted: '#48583A',
  accent: '#45630A',
  accentEnd: '#547A14',
  over: '#A9C46C',
  onAccent: '#FFFFFF',
  danger: '#880830',
  success: '#7A4A12',
  onSuccess: '#FFFFFF',
  done: '#07656B',
  onDone: '#FFFFFF',
  gold: '#8A6400',
  silver: '#66706A',
  bronze: '#96502A',
  skeleton: '#D2DDB8',
  light: '#FFFFFF',
  shade: 'rgba(52,72,28,0.17)',
  // Pale, so the dark words that stay above it (a field's name) read on it.
  scrim: 'rgba(226,234,206,0.4)',
  setType: {
    warmup: '#7D4E00',
    main: '#1F2C18',
    left: '#1F5590',
    right: '#60439A',
    drop: '#92266C',
    failure: '#A53019',
    cooldown: '#0A615E',
  },
  superset: ['#0A615E', '#874010', '#6A3D98', '#655100', '#1F5590', '#92266C'],
  sleepStage: { awake: '#A86A08', light: '#3B80AE', deep: '#284A94', rem: '#7B5AAC', asleep: '#35708F', out_of_bed: '#48583A' },
};

/** The darkest any pixel of Matcha's foam is (scripts/theme/matcha-ground.py holds it to this), so words on the page are checked against it. */
export const MATCHA_GROUND_DARKEST = '#CFDBB3';

/** Matcha's shares of the accent: soft green lines, cream glass. */
export const MATCHA_TINT: ThemeTint = { line: 0.15, edge: 0.12, soft: 0.14, wash: 0.07, glow: 0.22, glass: 0.45, glassEdge: 0.1, topLight: 0.9 };
