import type { ThemeSourceColors, ThemeTint } from './theme.ts';

/**
 * Ronin's colours: ink black with a breath of red, cards like dark lacquer, a vermilion to crimson gradient for action
 * and live state, aged gold for records, type the off-white of rice paper. Red is the accent here, so danger is amber:
 * an error or a delete never reads as a button to press, and a button never as an error.
 */
export const RONIN_COLORS: ThemeSourceColors = {
  canvas: '#0C0807',
  surface: '#1C1311',
  raised: '#2B1F1C',
  panel: '#2B1F1C',
  edge: '#7D6B65',
  ink: '#F5ECDC',
  inkMuted: '#B6A699',
  accent: '#FF6048',
  accentEnd: '#E93F50',
  over: '#96503F',
  onAccent: '#0C0605',
  danger: '#FFBE3D',
  success: '#7FD3CC',
  onSuccess: '#0C0807',
  done: '#3FC79A',
  onDone: '#0C0807',
  gold: '#D8B36C',
  silver: '#CFC8BD',
  bronze: '#B97A52',
  skeleton: '#251A17',
  light: '#FFF3E4',
  shade: 'rgba(0,0,0,0.6)',
  scrim: 'rgba(12,8,7,0.3)',
  setType: {
    warmup: '#EBCF7C',
    main: '#F5ECDC',
    left: '#7FB6E8',
    right: '#B7A2E8',
    drop: '#F08CB8',
    failure: '#FF8468',
    cooldown: '#6CCFA0',
  },
  superset: ['#55C4B8', '#F0A05C', '#BFA6EC', '#E3CB6E', '#82B8EA', '#F296BE'],
  sleepStage: { awake: '#EBB65A', light: '#7FB6E8', deep: '#5F74DC', rem: '#B7A2E8', asleep: '#94B8E4', out_of_bed: '#B6A699' },
};

/** Ronin's shares of the accent: thin lines and a low glow, so the red stays with what can be pressed. */
export const RONIN_TINT: ThemeTint = { line: 0.1, edge: 0.13, soft: 0.17, wash: 0.07, glow: 0.3, glass: 0.09, glassEdge: 0.15, topLight: 0.08 };
