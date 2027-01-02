import type { ThemeSourceColors, ThemeTint } from './theme.ts';

/**
 * Riptide's colours: deep sea at night, charged. Blue-black water under glassy cards, an aqua that runs into electric blue
 * like an energy gel for action and live state, citrus for what is good news. A dark theme.
 */
export const RIPTIDE_COLORS: ThemeSourceColors = {
  canvas: '#030C14',
  surface: '#0C1D2B',
  raised: '#15303F',
  panel: '#12293A',
  edge: '#547A90',
  ink: '#EAF8FC',
  inkMuted: '#8FB0C0',
  accent: '#1FF0E0',
  accentEnd: '#2FA8FF',
  over: '#14787F',
  onAccent: '#021018',
  danger: '#FF8D82',
  success: '#D3F34B',
  onSuccess: '#021018',
  done: '#4FD67A',
  onDone: '#021018',
  gold: '#FFD25A',
  silver: '#C4D8E2',
  bronze: '#EE9560',
  skeleton: '#10283A',
  light: '#EAF8FC',
  shade: 'rgba(0,4,10,0.6)',
  scrim: 'rgba(3,12,20,0.32)',
  setType: {
    warmup: '#FFB938',
    main: '#EAF8FC',
    left: '#62B4FF',
    right: '#B7A2FF',
    drop: '#FF7CC6',
    failure: '#FF7361',
    cooldown: '#62DE97',
  },
  superset: ['#35D6C4', '#FFA45C', '#C6AEFF', '#FFDA5E', '#74BBFF', '#FF94D2'],
  sleepStage: { awake: '#FFB938', light: '#56B2F5', deep: '#3F6BF0', rem: '#B7A2FF', asleep: '#7CBDF0', out_of_bed: '#8FB0C0' },
};

/** The lightest any pixel of Riptide's water is (scripts/theme/riptide-ground.py holds it to this), so words on the page are checked against it. */
export const RIPTIDE_GROUND_LIGHTEST = '#15354A';

/** Riptide's shares of the accent: glass with a wet edge, and a glow that stays on what can be pressed. */
export const RIPTIDE_TINT: ThemeTint = { line: 0.11, edge: 0.15, soft: 0.14, wash: 0.07, glow: 0.32, glass: 0.1, glassEdge: 0.18, topLight: 0.11 };
