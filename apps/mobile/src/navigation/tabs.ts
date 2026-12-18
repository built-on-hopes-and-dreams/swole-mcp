import type { GlyphSlot } from '@swole/shared';

/**
 * The five tabs of the bottom control pane, left to right. Dashboard sits in the middle, raised,
 * and is where the app opens. `name` is the route file in app/(app)/(main)/(tabs).
 */
export const TABS = [
  { name: 'network', href: '/network', label: 'Network', glyph: 'tab.network' },
  { name: 'lifestyle', href: '/lifestyle', label: 'Lifestyle', glyph: 'tab.lifestyle' },
  { name: 'index', href: '/', label: 'Dashboard', glyph: 'tab.dashboard', raised: true },
  { name: 'progress', href: '/progress', label: 'Progress', glyph: 'tab.progress' },
  { name: 'library', href: '/library', label: 'Library', glyph: 'tab.library' },
] as const satisfies readonly { name: string; href: string; label: string; glyph: GlyphSlot; raised?: boolean }[];

/** True on a screen that shows the control pane. */
export const isTabPath = (path: string) => TABS.some((tab) => tab.href === path);

export type TabName = (typeof TABS)[number]['name'];

/** True when `tab` is the open tab (at `path`) or next to it, so a swipe can bring it into view. */
export const besideOpenTab = (path: string, tab: TabName) => {
  const open = TABS.findIndex((x) => x.href === path);
  return open >= 0 && Math.abs(open - TABS.findIndex((x) => x.name === tab)) <= 1;
};

/** A tab's label, as its button shows it. */
export const tabLabel = (tab: TabName) => {
  const found = TABS.find((x) => x.name === tab);
  if (!found) throw new Error(`No tab named ${tab}`);
  return found.label;
};

/** The tab `step` places from the one at `path` (-1 left, 1 right), or null past either end. */
export const tabBeside = (path: string, step: -1 | 1) => {
  const open = TABS.findIndex((x) => x.href === path);
  if (open < 0) throw new Error(`${path} is not a tab`);
  return TABS[open + step] ?? null;
};
