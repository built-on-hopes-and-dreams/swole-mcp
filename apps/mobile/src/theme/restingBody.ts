import { mixColor, type ThemeTokens } from '@swole/shared';

/** The 3D body with nothing worked in it: the theme's own grey, in the body map and the measurement pictures. */
export const restingBody = (t: ThemeTokens) => mixColor(t.colors.raised, t.colors.inkMuted, 0.42);
