import { SLATE_COLORS, SLATE_TINT, defineTheme } from '@swole/shared';
import { MEASURES } from './measures';

/** Slate: white cards on pale grey, slate blue for action. What is lit throws a soft shadow of its own colour instead of light. */
export const slate = defineTheme({ ...MEASURES, id: 'slate', name: 'Slate', scheme: 'light', tint: SLATE_TINT, colors: SLATE_COLORS, effects: { ...MEASURES.effects, aura: { ...MEASURES.effects.aura, wash: 0.13, corner: 0.18 }, glow: { sm: 4, md: 8, lg: 14 } } });
