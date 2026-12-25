import { RONIN_COLORS, RONIN_TINT, defineTheme } from '@swole/shared';
import { MEASURES } from './measures';

/** Ronin: ink black and dark lacquer, vermilion into crimson for action, aged gold for records. */
export const ronin = defineTheme({ ...MEASURES, id: 'ronin', name: 'Ronin', scheme: 'dark', tint: RONIN_TINT, colors: RONIN_COLORS, effects: { ...MEASURES.effects, glow: { sm: 6, md: 11, lg: 18 } } });
