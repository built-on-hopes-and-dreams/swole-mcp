import { VOLT_COLORS, VOLT_TINT, defineTheme } from '@swole/shared';
import { MEASURES } from './measures';

/** Volt (ADR 0032), the theme the app starts with: black and electric green. Its colours are shared with the API's pages. */
export const volt = defineTheme({ ...MEASURES, id: 'volt', name: 'Volt', scheme: 'dark', tint: VOLT_TINT, colors: VOLT_COLORS, effects: { ...MEASURES.effects, aura: { ...MEASURES.effects.aura, wash: 0.08, corner: 0.13 } } });
