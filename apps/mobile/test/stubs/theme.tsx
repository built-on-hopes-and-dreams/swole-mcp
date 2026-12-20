// Stands in for src/theme/ThemeProvider.tsx in render tests: the bundled theme's real tokens,
// without the provider (which loads fonts and fetches theme manifests). Glyphs draw as a plain
// element carrying their props.
import { createElement } from 'react';
import { volt } from '../../src/theme/volt';

export const useTheme = () => volt;
export const Glyph = (props: Record<string, unknown>) => createElement('Glyph', props);
export const SiteArt = (props: Record<string, unknown>) => createElement('SiteArt', props);
export const PoseArt = (props: Record<string, unknown>) => createElement('PoseArt', props);
