import type { ThemeSourceColors, ThemeTint } from './theme.ts';

/**
 * Obsidian's colours: blacks laid over blacks, a cool slate grey for action. Nothing is bright: what can be pressed or is
 * lit stands out by being lighter, and the few colours that carry a meaning (done, danger, kinds of set) are dusty.
 */
export const OBSIDIAN_COLORS: ThemeSourceColors = {
  canvas: '#050506',
  surface: '#131416',
  raised: '#1F2124',
  panel: '#1C1E21',
  edge: '#6B7078',
  ink: '#ECEEF1',
  inkMuted: '#8F959E',
  accent: '#AEBBCB',
  accentEnd: '#8797AC',
  over: '#5B6675',
  onAccent: '#08090A',
  danger: '#E0776F',
  success: '#7DB3BC',
  onSuccess: '#08090A',
  done: '#5FA878',
  onDone: '#08090A',
  gold: '#CDB06A',
  silver: '#B9C0C9',
  bronze: '#BD8560',
  skeleton: '#1B1D20',
  light: '#ECEEF1',
  shade: 'rgba(0,0,0,0.6)',
  scrim: 'rgba(5,5,6,0.36)',
  setType: {
    warmup: '#C9A063',
    main: '#ECEEF1',
    left: '#86A9D1',
    right: '#A79CCB',
    drop: '#C68FB0',
    failure: '#D9796C',
    cooldown: '#7FB08F',
  },
  superset: ['#7DB5AE', '#CB9468', '#AB9FCE', '#C5B06C', '#86A9D1', '#C68FB0'],
  sleepStage: { awake: '#C9A063', light: '#86A9D1', deep: '#5D78B4', rem: '#A79CCB', asleep: '#93A7C2', out_of_bed: '#8F959E' },
};

/** Obsidian's shares of the accent: thin grey lines and hardly any glow. */
export const OBSIDIAN_TINT: ThemeTint = { line: 0.12, edge: 0.15, soft: 0.13, wash: 0.05, glow: 0.2, glass: 0.07, glassEdge: 0.13, topLight: 0.07 };
