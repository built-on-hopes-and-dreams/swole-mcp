import { FIXED_TEXT_MAX } from '../../ui/cellSize';
import { useRef } from 'react';
import { Pressable, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNow } from '../../lib/useNow';
import { isTabPath } from '../../navigation/tabs';
import { CONTROL_PANE_HEIGHT, CONTROL_PANE_LIFT } from '../../ui/ControlPane';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { glow } from '../../ui/energy';
import { Body, Kicker, Label } from '../../ui/Text';
import { useActiveWorkout } from './hooks';
import { durationOf } from './format';

/**
 * Docked "workout running" bar on main screens. Tap = back in. Not on the dashboard, whose Resume
 * button already says the same, nor on the workout's own screens. On the other tabs it docks just
 * above the control pane.
 */
const BAR_HEIGHT = 60;

/** Drawers open over another screen; while one is up, the screen under it keeps its own spacing. */
const isDrawerPath = (path: string) => path.startsWith('/workout/add') || (path.startsWith('/exercise/') && path !== '/exercise/edit');

const barHidden = (path: string, running: boolean) =>
  !running || path === '/' || path.startsWith('/workout/active') || path.startsWith('/workout/add') || path.startsWith('/workout/recap') || path.startsWith('/workout/template/edit') || path.startsWith('/exercise/');

/** Where the bar's bottom edge sits above the screen's bottom edge. */
function barBottom(path: string, safeBottom: number, gap: number) {
  return isTabPath(path) ? CONTROL_PANE_HEIGHT + safeBottom + gap : safeBottom + gap;
}

/**
 * How much of the bottom of the current screen the bar covers, plus a gap: what lists and screens
 * pad by (ui/overlayInset). Tab screens already end LIFT above the control pane, so only the bar and
 * its gap, less that lift, count there.
 */
export function useWorkoutBarSpace(): number {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const path = usePathname();
  const running = useActiveWorkout((s) => !!s.workout);
  const last = useRef(0);
  if (isDrawerPath(path)) return last.current;
  const space = barHidden(path, running) ? 0 : isTabPath(path) ? BAR_HEIGHT + 2 * t.space.md - CONTROL_PANE_LIFT : insets.bottom + BAR_HEIGHT + 2 * t.space.md;
  last.current = space;
  return space;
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
    <Pressable
      onPress={() => router.push('/workout/active')}
      accessibilityRole="button"
      accessibilityLabel={`Resume ${w.name}`}
      style={({ pressed }) => ({
        position: 'absolute',
        left: t.space.md,
        right: t.space.md,
        bottom: barBottom(path, insets.bottom, t.space.md),
        height: BAR_HEIGHT,
        borderRadius: t.radius.sm,
        backgroundColor: pressed ? t.colors.raised : t.colors.surface,
        // A running workout is live state: outlined in the accent with its glow (ADR 0032).
        borderWidth: t.effects.stroke,
        borderColor: t.colors.accent,
        ...glow(t, 'md'),
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: t.space.md,
        gap: t.space.md,
      })}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Kicker numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX}>In progress</Kicker>
        <Body weight="700" numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX}>{w.name}</Body>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <Body weight="700" tone="accent" numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX} style={{ fontVariant: ['tabular-nums'] }}>{durationOf(w, now)}</Body>
        <Label numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX}>{done}/{total} sets</Label>
      </View>
      <Glyph name="arrow.forward" size={18} color={t.colors.accent} />
    </Pressable>
  );
}
