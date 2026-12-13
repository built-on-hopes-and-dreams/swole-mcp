import { createContext, use, useMemo, type PropsWithChildren } from 'react';
import type { GlyphSlot, ThemeTokens } from '@swole/shared';
import { iron } from './iron';
import { ironGlyphs, type GlyphProps, type GlyphSet } from './glyphs';

export interface Theme extends ThemeTokens {
  glyphs: GlyphSet;
}

const bundledDefault: Theme = { ...iron, glyphs: ironGlyphs };
const ThemeContext = createContext<Theme>(bundledDefault);

/**
 * ADR 0002. Today: the bundled default. Next: the user's selected/backend theme from the
 * per-user store, falling back to this default so render never waits.
 */
export function ThemeProvider({ children, theme = bundledDefault }: PropsWithChildren<{ theme?: Theme }>) {
  return <ThemeContext value={theme}>{children}</ThemeContext>;
}

export const useTheme = () => use(ThemeContext);

/** Renders the active theme's art for a glyph slot. */
export function Glyph({ name, ...props }: { name: GlyphSlot } & Partial<GlyphProps>) {
  const theme = useTheme();
  const Art = theme.glyphs[name];
  return <Art color={props.color ?? theme.colors.ink} size={props.size} />;
}

/** Memoised StyleSheet-like factory bound to the active theme. */
export function useThemedStyles<T>(factory: (t: Theme) => T): T {
  const theme = useTheme();
  return useMemo(() => factory(theme), [theme, factory]);
}
