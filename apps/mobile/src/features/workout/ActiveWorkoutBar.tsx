import { FIXED_TEXT_MAX } from '../../ui/cellSize';
import { useRef } from 'react';
import { View } from 'react-native';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNow } from '../../lib/useNow';
import { isTabPath } from '../../navigation/tabs';
import { PILL_H } from '../../ui/pill/pill';
import { pillBottom, pillDrop } from '../../ui/pill/room';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { DOCKED_BAR_HEIGHT, DockedBar } from '../../ui/DockedBar';
import { Body, Kicker, Label } from '../../ui/Text';
import { useUpdateBar } from '../updates/useUpdates';
import { useActiveWorkout } from './hooks';
import { durationOf } from './format';

/**
 * Docked "workout running" bar on main screens. Tap = back in. Not on the dashboard, whose Resume
 * button already says the same, nor on the workout's own screens. On the other tabs it docks just
 * above the tabs' pill, and goes down into its place while the pill is away (ui/DockedBar).
 */
/** Drawers open over another screen; while one is up, the screen under it keeps its own spacing. */
const isDrawerPath = (path: string) => path.startsWith('/workout/add') || (path.startsWith('/exercise/') && path !== '/exercise/edit');

const barHidden = (path: string, running: boolean) =>
  !running || path === '/' || path.startsWith('/workout/active') || path.startsWith('/workout/add') || path.startsWith('/workout/recap') || path.startsWith('/workout/template/edit') || path.startsWith('/exercise/');

/** Where the bar's bottom edge sits above the screen's bottom edge. */
export function barBottom(path: string, safeBottom: number, gap: number) {
  return isTabPath(path) ? PILL_H + pillBottom(safeBottom, gap) + gap : safeBottom + 2 * gap;
}

/** How much of a tab's bottom is covered while the pill stands there: by it, or, higher, by the bar docked over it. */
const tabSpace = (bar: boolean, safeBottom: number, gap: number) => PILL_H + pillBottom(safeBottom, gap) + (bar ? DOCKED_BAR_HEIGHT + 2 * gap : gap);

/**
 * How much of a tab page's end stays covered once the pill has gone, as it has at every page's end (ui/pill/hide): nothing, or the bar
 * that went down into its place. A page whose end the pill does not leave keeps the pill's room itself (ui/pill/TabScrollView).
 */
export const tabEnd = (bar: boolean, safeBottom: number, gap: number) => (bar ? tabSpace(true, safeBottom, gap) - pillDrop(gap) : 0);

/**
 * How much of the bottom of the current screen something floating covers, plus a gap: what lists and
 * screens pad by (ui/overlayInset). `of: 'tabs'`: for the ends of the tab pages alone (`tabEnd`), which keep
 * theirs while a screen is open over them, so nothing in them moves as it comes and goes.
 */
export function useBottomSpace(of: 'screen' | 'tabs'): number {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const path = usePathname();
  const running = useActiveWorkout((s) => !!s.workout);
  const update = useUpdateBar() !== null;
  const last = useRef(0);
  if (isDrawerPath(path) || (of === 'tabs' && !isTabPath(path))) return last.current;
  // The update's bar stands on the tabs alone, and never beside a workout's.
  const bar = !barHidden(path, running) || (update && isTabPath(path));
  last.current = isTabPath(path) ? (of === 'tabs' ? tabEnd : tabSpace)(bar, insets.bottom, t.space.sm) : bar ? insets.bottom + DOCKED_BAR_HEIGHT + 2 * t.space.md : 0;
  return last.current;
}

export function ActiveWorkoutBar() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const path = usePathname();
  // Primitives only: the bar sits above every screen, so it must not redraw on each keystroke
  // or tick of the workout, only when what it shows changes.
  const name = useActiveWorkout((s) => s.workout?.name ?? null);
  const startedAt = useActiveWorkout((s) => s.workout?.startedAt ?? null);
  const done = useActiveWorkout((s) => s.workout?.exercises.reduce((n, e) => n + e.sets.filter((x) => x.doneAt).length, 0) ?? 0);
  const total = useActiveWorkout((s) => s.workout?.exercises.reduce((n, e) => n + e.sets.length, 0) ?? 0);
  const hidden = barHidden(path, name !== null);
  const now = useNow(1000, hidden || startedAt === null ? null : Date.parse(startedAt));
  if (hidden || name === null || startedAt === null) return null;
  const w = { name, startedAt, endedAt: null };
  return (
    <DockedBar onPill={isTabPath(path)} bottom={barBottom(path, insets.bottom, t.space.sm)} label={`Resume ${w.name}`} onPress={() => router.push('/workout/active')}>
      <View pointerEvents="none" style={{ flex: 1, gap: 2 }}>
        <Kicker numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX}>In progress</Kicker>
        <Body weight="700" numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX}>{w.name.trim() || 'Workout'}</Body>
      </View>
      <View pointerEvents="none" style={{ alignItems: 'flex-end', gap: 2 }}>
        <Body weight="700" tone="accent" numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX} style={{ fontVariant: ['tabular-nums'] }}>{durationOf(w, now)}</Body>
        <Label numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX}>{done}/{total} sets</Label>
      </View>
      <View pointerEvents="none">
        <Glyph name="arrow.forward" size={18} color={t.colors.accent} />
      </View>
    </DockedBar>
  );
}
