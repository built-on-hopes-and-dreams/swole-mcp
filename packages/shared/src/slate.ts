import type { ThemeSourceColors, ThemeTint } from './theme.ts';

/**
 * Slate's colours: a light theme, white cards on pale blue-grey, with slate blue for action and live state. Every
 * text colour clears WCAG AA on canvas, surface and raised, as Volt's do (theme.test.ts).
 */
export const SLATE_COLORS: ThemeSourceColors = {
  canvas: '#E8ECF1',
  surface: '#FFFFFF',
  raised: '#EDF1F5',
  edge: '#7B899C',
  ink: '#1B2430',
  inkMuted: '#526071',
  accent: '#3A5A80',
  accentEnd: '#51739C',
  onAccent: '#FFFFFF',
  danger: '#B42335',
  success: '#0B6B7E',
  onSuccess: '#FFFFFF',
  done: '#0B7038',
  onDone: '#FFFFFF',
  gold: '#A67300',
  silver: '#6B7786',
  bronze: '#A4551F',
  skeleton: '#DCE2E9',
  light: '#FFFFFF',
  shade: 'rgba(41,59,84,0.16)',
  // Pale, so the dark words that stay above it (a field's name, a count on a photo) read on it.
  scrim: 'rgba(226,231,238,0.72)',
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
  sleepStage: { awake: '#D98A00', light: '#6FA8E8', deep: '#2F4BC7', rem: '#8E6BD1', asleep: '#5B8FD6', out_of_bed: '#526071' },
};

/** Slate's shares of the accent: lines a little lighter than Volt's, since dark on white reads stronger. */
export const SLATE_TINT: ThemeTint = { line: 0.13, edge: 0.15, soft: 0.13, wash: 0.07, glow: 0.24, glass: 0.45, glassEdge: 0.1, topLight: 0.9 };
