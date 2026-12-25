import type { ThemeSourceColors, ThemeTint } from './theme.ts';

/**
 * Orchid's colours: calm plum surfaces near black, a rose to soft violet gradient for action and live state, rose gold
 * for records, warm white type. The colour is kept to the accents. Danger is a warm coral, apart from the rose for every
 * eye (theme.test.ts).
 */
export const ORCHID_COLORS: ThemeSourceColors = {
  canvas: '#0F0A13',
  surface: '#1D1524',
  raised: '#2B2134',
  panel: '#2B2134',
  edge: '#786B85',
  ink: '#FBF4F1',
  inkMuted: '#B2A4B8',
  accent: '#F48FB1',
  accentEnd: '#B49AFA',
  over: '#96557F',
  onAccent: '#170B16',
  danger: '#FF8250',
  success: '#74DDE0',
  onSuccess: '#0F0A13',
  done: '#4BE07C',
  onDone: '#0F0A13',
  gold: '#EFBE9E',
  silver: '#D3CDDF',
  bronze: '#C4826B',
  skeleton: '#261C2E',
  light: '#FFF4F2',
  shade: 'rgba(4,0,8,0.55)',
  scrim: 'rgba(15,10,19,0.3)',
  setType: {
    warmup: '#FFC163',
    main: '#FBF4F1',
    left: '#7DB9FF',
    right: '#BBA0FF',
    drop: '#FF86CE',
    failure: '#FF7F62',
    cooldown: '#62DBA2',
  },
  superset: ['#4ED0C4', '#FFA968', '#C7A9FF', '#F3D26B', '#7FBEFF', '#FF9CD2'],
  sleepStage: { awake: '#FFC163', light: '#7DB9FF', deep: '#6272F0', rem: '#BBA0FF', asleep: '#8FBCFF', out_of_bed: '#B2A4B8' },
};

/** Orchid's shares of the accent: a quieter glow than Volt's, since the rose is already warm on the plum. */
export const ORCHID_TINT: ThemeTint = { line: 0.12, edge: 0.15, soft: 0.16, wash: 0.08, glow: 0.3, glass: 0.1, glassEdge: 0.16, topLight: 0.09 };
