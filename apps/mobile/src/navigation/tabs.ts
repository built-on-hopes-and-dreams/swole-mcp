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

/** The tabs the pager draws with tab `index` open: it and its neighbours, so a swipe finds the next one drawn. */
export function tabsToRender(index: number, count: number): number[] {
  return [index - 1, index, index + 1].filter((i) => i >= 0 && i < count);
}

/**
 * How lit tab `index` is with the pager at `progress` (the page under the finger, fractional mid-swipe):
 * 1 on it, falling to 0 a whole tab away (ADR 0042).
 */
export function litShare(progress: number, index: number): number {
  'worklet';
  return Math.max(0, 1 - Math.abs(progress - index));
}
