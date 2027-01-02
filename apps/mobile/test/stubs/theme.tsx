// Stands in for src/theme/ThemeProvider.tsx in render tests: the bundled theme's real tokens,
// without the provider (which reads the phone's choice). Glyphs draw as a plain
// element carrying their props.
import { createContext, createElement, use, type ReactNode } from 'react';
import { orchid } from '../../src/theme/orchid';
import { ronin } from '../../src/theme/ronin';
import { atlas } from '../../src/theme/atlas';
import { matcha } from '../../src/theme/matcha';
import { obsidian } from '../../src/theme/obsidian';
import { riptide } from '../../src/theme/riptide';
import { slate } from '../../src/theme/slate';
import { volt } from '../../src/theme/volt';

export const THEMES = [volt, slate, orchid, ronin, obsidian, atlas, riptide, matcha];
const Context = createContext<typeof volt>(volt);
export const useTheme = () => use(Context);
export const Themed = ({ theme, children }: { theme: typeof volt; children?: ReactNode }) => createElement(Context, { value: theme }, children);
export const Glyph = (props: Record<string, unknown>) => createElement('Glyph', props);
export const SiteArt = (props: Record<string, unknown>) => createElement('SiteArt', props);
export const PoseArt = (props: Record<string, unknown>) => createElement('PoseArt', props);
