import { createContext, use, useEffect, useMemo, type PropsWithChildren } from 'react';
import * as SystemUI from 'expo-system-ui';
import type { GlyphSlot, ThemeTokens } from '@swole/shared';
import { volt } from './volt';
import { voltGlyphs, type GlyphProps, type GlyphSet } from './glyphs';
import { voltBodyArt, type BodyArt, type PoseArtProps, type PoseId, type SiteArtProps, type SiteId } from './bodyArt';

export interface Theme extends ThemeTokens {
  glyphs: GlyphSet;
  /** Measurement-site pictures and photo pose outlines (B-2, B-4). */
  art: BodyArt;
}

const bundledDefault: Theme = { ...volt, glyphs: voltGlyphs, art: voltBodyArt };
const ThemeContext = createContext<Theme>(bundledDefault);

/**
 * ADR 0002. Today: the bundled default. Next: the user's selected/backend theme from the
 * per-user store, falling back to this default so render never waits.
 */
export function ThemeProvider({ children, theme = bundledDefault }: PropsWithChildren<{ theme?: Theme }>) {
  // The native root view paints behind every screen (launch, fades, a frame with nothing drawn).
  // Keep it the active theme's canvas so no other colour can ever flash through
  // (https://docs.expo.dev/versions/latest/sdk/system-ui/). app.json sets the same colour natively
  // for the moment before JS runs.
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(theme.colors.canvas);
  }, [theme.colors.canvas]);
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

/** The active theme's picture of where the tape goes at a measurement site. */
export function SiteArt({ site, ...p }: { site: SiteId } & SiteArtProps) {
  const Art = useTheme().art.site[site];
  return <Art {...p} />;
}

/** The active theme's outline for a progress photo pose. */
export function PoseArt({ pose, ...p }: { pose: PoseId } & PoseArtProps) {
  const Art = useTheme().art.pose[pose];
  return <Art {...p} />;
}
