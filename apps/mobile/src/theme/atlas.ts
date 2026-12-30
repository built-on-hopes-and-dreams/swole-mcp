import { ATLAS_COLORS, ATLAS_TINT, defineTheme } from '@swole/shared';
import { MEASURES } from './measures';

/** Atlas: a creased map on sand, paper cards, brown ink, the sea for action. Its page has a ground of its own (ui/Ground). */
export const atlas = defineTheme({ ...MEASURES, id: 'atlas', name: 'Atlas', scheme: 'light', tint: ATLAS_TINT, colors: ATLAS_COLORS, effects: { ...MEASURES.effects, glow: { sm: 4, md: 8, lg: 14 } } });
