import { MATCHA_COLORS, MATCHA_TINT, defineTheme } from '@swole/shared';
import { MEASURES } from './measures';

/** Matcha: milk swirled into whisked green, cream cards, leaf green for action. Its page has a ground of its own (ui/Ground). */
export const matcha = defineTheme({ ...MEASURES, id: 'matcha', name: 'Matcha', scheme: 'light', tint: MATCHA_TINT, colors: MATCHA_COLORS, effects: { ...MEASURES.effects, glow: { sm: 4, md: 8, lg: 14 } } });
