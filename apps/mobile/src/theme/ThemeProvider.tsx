import { createContext, use, useEffect, useMemo, type PropsWithChildren } from 'react';
import { AppState, Appearance, type ImageSourcePropType } from 'react-native';
import * as SystemUI from 'expo-system-ui';
import type { GlyphSlot, ThemeTokens } from '@swole/shared';
import { followRootBackground } from './rootBackground';
import { useChosenTheme } from './chosen';
import { orchid } from './orchid';
import { ronin } from './ronin';
import { atlas } from './atlas';
import { matcha } from './matcha';
import { obsidian } from './obsidian';
import { restingBody } from './restingBody';
import { riptide } from './riptide';
import { slate } from './slate';
import { volt } from './volt';
import { voltGlyphs, type GlyphProps, type GlyphSet } from './glyphs';
import { bodyArt, type BodyArt, type PoseArtProps, type PoseId, type SiteArtProps, type SiteId } from './bodyArt';

export interface Theme extends ThemeTokens {
  glyphs: GlyphSet;
  /** Measurement-site pictures and photo pose outlines (B-2, B-4). */
  art: BodyArt;
  /** What the page itself is made of, drawn once behind everything on it (ui/Ground). None: the plain canvas. */
  ground?: ImageSourcePropType;
}

/** The themes that come with the app, the first one its default. A new one is one more set of values here. */
export const THEMES: readonly [Theme, ...Theme[]] = [
  { ...volt, glyphs: voltGlyphs, art: bodyArt },
  { ...slate, glyphs: voltGlyphs, art: bodyArt },
  { ...orchid, glyphs: voltGlyphs, art: bodyArt },
  { ...ronin, glyphs: voltGlyphs, art: bodyArt },
  { ...obsidian, glyphs: voltGlyphs, art: bodyArt },
  { ...atlas, glyphs: voltGlyphs, art: bodyArt, ground: require('../../assets/themes/atlas-ground.webp') },
  { ...riptide, glyphs: voltGlyphs, art: bodyArt, ground: require('../../assets/themes/riptide-ground.webp') },
  { ...matcha, glyphs: voltGlyphs, art: bodyArt, ground: require('../../assets/themes/matcha-ground.webp') },
];
const ThemeContext = createContext<Theme>(THEMES[0]);

/** The theme chosen on this phone (theme/chosen), for the whole app and what the phone draws around it (ADR 0002, 0075). */
export function ThemeProvider({ children }: PropsWithChildren) {
  const id = useChosenTheme();
  const theme = id === null ? THEMES[0] : THEMES.find((x) => x.id === id);
  if (!theme) throw new Error(`No theme named ${id}`);
  // The phone's own parts: its dialogs and pickers, the bars' icons, the keyboard on iOS.
  useEffect(() => Appearance.setColorScheme(theme.scheme), [theme.scheme]);
  // The native root view keeps the active theme's canvas, set while there is an Activity to paint
  // (theme/rootBackground.ts), so no other colour can ever flash through.
  useEffect(
    () =>
      followRootBackground(theme.colors.canvas, {
        appState: AppState,
        set: SystemUI.setBackgroundColorAsync,
        report: (e) => console.warn('[theme] setting the root background colour failed', e),
      }),
    [theme.colors.canvas],
  );
  return <Themed theme={theme}>{children}</Themed>;
}

/** A part of the app in a theme of its own: a theme's preview is drawn by the parts it previews. */
export const Themed = ({ theme, children }: PropsWithChildren<{ theme: Theme }>) => <ThemeContext value={theme}>{children}</ThemeContext>;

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
export function SiteArt({ site, side }: { site: SiteId } & Pick<SiteArtProps, 'side'>) {
  const t = useTheme();
  const Art = t.art.site[site];
  return <Art size={t.size.sitePicture} color={restingBody(t)} mark={t.colors.accent} ink={t.colors.inkMuted} side={side} />;
}

/** The active theme's outline for a progress photo pose. */
export function PoseArt({ pose, ...p }: { pose: PoseId } & PoseArtProps) {
  const Art = useTheme().art.pose[pose];
  return <Art {...p} />;
}
