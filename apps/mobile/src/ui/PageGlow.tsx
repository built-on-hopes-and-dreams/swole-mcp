import { memo } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { withAlpha } from '@swole/shared';
import { useTheme, type Theme } from '../theme/ThemeProvider';

/** How a light falls off from its middle: share of the radius, share of its strength. Eased, so it has no visible edge. */
const FALLOFF = [
  [0, 1],
  [0.25, 0.72],
  [0.5, 0.36],
  [0.75, 0.1],
  [1, 0],
] as const;

const lights = (t: Theme, width: number) =>
  t.effects.pageGlow
    .map(({ color, x, y, radius, strength }) => {
      const stops = FALLOFF.map(([at, share]) => `${withAlpha(t.colors[color], strength * share)} ${at * 100}%`).join(', ');
      return `radial-gradient(circle ${Math.round(width * radius)}px at ${x * 100}% ${y * 100}%, ${stops})`;
    })
    .join(', ');

/**
 * What every page lies on: the canvas with a few soft lights in it, set by the theme (`effects.pageGlow`). It
 * stays still while the page scrolls over it, and it is one plain view, so nothing is redrawn for it.
 */
export const PageGlow = memo(function PageGlow() {
  const t = useTheme();
  const { width } = useWindowDimensions();
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.canvas, backgroundImage: lights(t, width) }]} />;
});
