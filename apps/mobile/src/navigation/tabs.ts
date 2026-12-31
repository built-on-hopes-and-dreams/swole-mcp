import type { GlyphSlot } from '@swole/shared';

/**
 * The five tabs of the pill at the bottom, left to right, each like the others. The app opens on Dashboard. `name` is the route file in app/(app)/(main)/(tabs).
 */
export const TABS = [
  { name: 'network', href: '/network', label: 'Network', glyph: 'tab.network' },
  { name: 'lifestyle', href: '/lifestyle', label: 'Lifestyle', glyph: 'tab.lifestyle' },
  { name: 'index', href: '/', label: 'Dashboard', glyph: 'tab.dashboard' },
  { name: 'progress', href: '/progress', label: 'Progress', glyph: 'tab.progress' },
  { name: 'library', href: '/library', label: 'Library', glyph: 'tab.library' },
] as const satisfies readonly { name: string; href: string; label: string; glyph: GlyphSlot }[];

/** True on a screen that shows the tabs' pill. */
export const isTabPath = (path: string) => TABS.some((tab) => tab.href === path);

export type TabName = (typeof TABS)[number]['name'];

/** A tab's label, as its button shows it. */
export const tabLabel = (tab: TabName) => {
  const found = TABS.find((x) => x.name === tab);
  if (!found) throw new Error(`No tab named ${tab}`);
  return found.label;
};
