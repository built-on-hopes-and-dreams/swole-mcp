import { View, type DimensionValue } from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedReaction, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { litShare } from '../navigation/tabs';
import { useTabProgress } from '../navigation/tabProgress';

/** One pulse, there and back: dim to full. */
const PULSE_MS = 700;
const DIM = 0.55;

/**
 * Stands in for a tab page the router hasn't opened yet, while it slides in on a swipe (ADR 0042):
 * the page's frame (safe area, `Screen`'s padding), a title, a sub-line and a few cards in
 * `colors.skeleton`, pulsing. Cheap by design: plain views, and one pulse for the whole page that
 * runs on the UI thread, not one per block, and only while some of the page is on screen (the pager
 * keeps it ready beside the open tab); it goes when the real page takes its place.
 */
export function TabSkeleton({ label, index }: { label: string; index: number }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const progress = useTabProgress();
  const pulse = useSharedValue(DIM);
  // Pulse while the page shows (the pager is less than a page away), rest dim otherwise.
  useAnimatedReaction(
    () => litShare(progress.value, index) > 0,
    (shown, was) => {
      if (shown === was) return;
      if (shown) pulse.value = withRepeat(withTiming(1, { duration: PULSE_MS, easing: Easing.inOut(Easing.quad) }), -1, true);
      else {
        cancelAnimation(pulse);
        pulse.value = DIM;
      }
    },
  );
  const style = useAnimatedStyle(() => ({ opacity: pulse.value }));

  const block = (width: DimensionValue, height: number, radius = t.radius.sm) => ({ width, height, borderRadius: radius, backgroundColor: t.colors.skeleton });

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`Loading ${label}`}
      style={{ flex: 1, backgroundColor: t.colors.canvas, paddingTop: insets.top + t.space.md, paddingHorizontal: t.space.lg }}
    >
      <Animated.View style={[{ gap: t.space.md }, style]}>
        {/* TabHeader: title, then a sub-line. */}
        <View style={{ gap: t.space.sm, marginBottom: t.space.sm }}>
          <View style={block('55%', 36)} />
          <View style={block('80%', 16)} />
        </View>
        <View style={block('100%', 140, t.radius.md)} />
        <View style={block('100%', 96, t.radius.md)} />
        <View style={block('100%', 96, t.radius.md)} />
      </Animated.View>
    </View>
  );
}
