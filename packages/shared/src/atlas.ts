import type { ThemeSourceColors, ThemeTint } from './theme.ts';

/**
 * Atlas's colours: an old map unfolded on a beach. Sand under paper cards, words in brown ink, the sea for action and
 * terracotta for danger. A light theme.
 */
export const ATLAS_COLORS: ThemeSourceColors = {
  canvas: '#EBE0CA',
  surface: '#FBF7EC',
  raised: '#E9DDC5',
  panel: '#FDFAF2',
  edge: '#82705A',
  ink: '#33271B',
  inkMuted: '#61503D',
  accent: '#1C5A70',
  accentEnd: '#2B6E84',
  over: '#7FB0BE',
  onAccent: '#FFFFFF',
  danger: '#922C13',
  success: '#0F6260',
  onSuccess: '#FFFFFF',
  done: '#3C6A1E',
  onDone: '#FFFFFF',
  gold: '#8E6500',
  silver: '#6C6A66',
  bronze: '#96502A',
  skeleton: '#DCCDB0',
  light: '#FFFFFF',
  shade: 'rgba(84,62,36,0.18)',
  // Pale, so the dark words that stay above it (a field's name) read on it.
  scrim: 'rgba(238,228,208,0.4)',
  setType: {
    warmup: '#7D5000',
    main: '#33271B',
    left: '#1F578F',
    right: '#65459A',
    drop: '#93276A',
    failure: '#A2301A',
    cooldown: '#2B6236',
  },
  superset: ['#12605A', '#8A4312', '#6C3F97', '#6A5400', '#1F578F', '#93276A'],
  sleepStage: { awake: '#A8690A', light: '#3F7FA6', deep: '#27488A', rem: '#7B5AA8', asleep: '#38708F', out_of_bed: '#61503D' },
};

/** The darkest any pixel of Atlas's ground is (scripts/theme/atlas-ground.py holds it to this), so words on the page are checked against it. */
export const ATLAS_GROUND_DARKEST = '#D4C8AC';

/** Atlas's shares of the accent: brown lines lean to the sea only a little. */
export const ATLAS_TINT: ThemeTint = { line: 0.15, edge: 0.1, soft: 0.13, wash: 0.07, glow: 0.22, glass: 0.45, glassEdge: 0.1, topLight: 0.9 };
