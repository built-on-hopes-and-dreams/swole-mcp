import { ORCHID_COLORS, ORCHID_TINT, defineTheme } from '@swole/shared';
import { MEASURES } from './measures';

/** Orchid: plum near black, rose into soft violet for action, rose gold for records. Its light is softer than Volt's. */
export const orchid = defineTheme({ ...MEASURES, id: 'orchid', name: 'Orchid', scheme: 'dark', tint: ORCHID_TINT, colors: ORCHID_COLORS, effects: { ...MEASURES.effects, glow: { sm: 6, md: 11, lg: 18 } } });
