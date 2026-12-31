import { OBSIDIAN_COLORS, OBSIDIAN_TINT, defineTheme } from '@swole/shared';
import { MEASURES } from './measures';

/** Obsidian: black on black, slate grey for action. What matters is lighter, not brighter. */
export const obsidian = defineTheme({ ...MEASURES, id: 'obsidian', name: 'Obsidian', scheme: 'dark', tint: OBSIDIAN_TINT, colors: OBSIDIAN_COLORS, effects: { ...MEASURES.effects, aura: { ...MEASURES.effects.aura, wash: 0.1, corner: 0.14 }, glow: { sm: 4, md: 8, lg: 14 } } });
