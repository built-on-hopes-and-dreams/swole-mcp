import { RIPTIDE_COLORS, RIPTIDE_TINT, defineTheme } from '@swole/shared';
import { MILD_LIGHT, MEASURES } from './measures';

/** Riptide: deep water at night, charged aqua into electric blue for action, citrus for good news. Its page is lit from above (ui/Ground). Aqua is bright, so a little of it goes a long way on the opening card. */
export const riptide = defineTheme({ ...MEASURES, id: 'riptide', name: 'Riptide', scheme: 'dark', tint: RIPTIDE_TINT, colors: RIPTIDE_COLORS, effects: { ...MILD_LIGHT, aura: { ...MILD_LIGHT.aura, wash: 0.11, corner: 0.16 } } });
