import { Pressable, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNow } from '../../lib/useNow';
import { isTabPath } from '../../navigation/tabs';
import { CONTROL_PANE_HEIGHT } from '../../ui/ControlPane';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { Body, Label } from '../../ui/Text';
import { useActiveWorkout } from './hooks';
import { durationOf } from './format';

/**
 * Docked "workout running" bar on main screens. Tap = back in. Not on the dashboard, whose Resume
 * button already says the same, nor on the workout's own screens. On the other tabs it docks just
 * above the control pane.
 */
export function ActiveWorkoutBar() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const path = usePathname();
  const w = useActiveWorkout((s) => s.workout);
  const hidden = !w || path === '/' || path.startsWith('/workout/active') || path.startsWith('/workout/add') || path.startsWith('/workout/recap') || path.startsWith('/exercise/');
  const now = useNow(1000, !hidden);
  if (hidden) return null;
  const done = w.exercises.reduce((n, e) => n + e.sets.filter((s) => s.doneAt).length, 0);
  const total = w.exercises.reduce((n, e) => n + e.sets.length, 0);
  return (
    <Pressable
      onPress={() => router.push('/workout/active')}
      accessibilityRole="button"
      accessibilityLabel={`Resume ${w.name}`}
      style={({ pressed }) => ({
        position: 'absolute',
        left: t.space.md,
        right: t.space.md,
        bottom: insets.bottom + (isTabPath(path) ? CONTROL_PANE_HEIGHT : 0) + t.space.md,
        height: 60,
        borderRadius: t.radius.sm,
        backgroundColor: pressed ? t.colors.line : t.colors.surface,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: t.space.md,
        gap: t.space.md,
      })}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Label>In progress</Label>
        <Body weight="700" numberOfLines={1}>{w.name}</Body>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <Body weight="700" style={{ fontVariant: ['tabular-nums'] }}>{durationOf(w, now)}</Body>
        <Label>{done}/{total} sets</Label>
      </View>
      <Glyph name="arrow.forward" size={18} color={t.colors.inkMuted} />
    </Pressable>
  );
}
