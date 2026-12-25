import type { ThemeSourceColors, ThemeTint } from './theme.ts';

/**
 * Slate's colours: a light theme, white cards on pale blue-grey, with slate blue for action and live state. Every
 * text colour clears WCAG AA on canvas, surface and raised, as Volt's do (theme.test.ts).
 */
export const SLATE_COLORS: ThemeSourceColors = {
  canvas: '#EDF0F4',
  surface: '#FFFFFF',
  raised: '#DEE4EB',
  panel: '#FFFFFF',
  edge: '#728095',
  ink: '#1B2430',
  inkMuted: '#4C5969',
  accent: '#3A5A80',
  accentEnd: '#51739C',
  over: '#8FB0D6',
  onAccent: '#FFFFFF',
  danger: '#AE2032',
  success: '#0B6B7E',
  onSuccess: '#FFFFFF',
  done: '#0B7038',
  onDone: '#FFFFFF',
  gold: '#A06E00',
  silver: '#6B7786',
  bronze: '#A4551F',
  skeleton: '#CBD4DE',
  light: '#FFFFFF',
  shade: 'rgba(41,59,84,0.16)',
  // Pale, so the dark words that stay above it (a field's name, a count on a photo) read on it.
  scrim: 'rgba(231,235,241,0.72)',
  setType: {
    warmup: '#8A5200',
    main: '#1B2430',
    left: '#1F5FA8',
    right: '#6B45B5',
    drop: '#A82478',
    failure: '#B3321F',
    cooldown: '#1D6B3E',
  },
  superset: ['#0B6B63', '#9A4600', '#7A3FB0', '#735C00', '#1F5FA8', '#A8246F'],
  sleepStage: { awake: '#B87400', light: '#4A8BD6', deep: '#2F4BC7', rem: '#8E6BD1', asleep: '#3F76C2', out_of_bed: '#4C5969' },
};

/** Slate's shares of the accent: lines a little lighter than Volt's, since dark on white reads stronger. */
export const SLATE_TINT: ThemeTint = { line: 0.13, edge: 0.15, soft: 0.13, wash: 0.07, glow: 0.24, glass: 0.45, glassEdge: 0.1, topLight: 0.9 };
