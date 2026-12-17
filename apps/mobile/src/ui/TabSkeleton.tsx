import { useEffect } from 'react';
import { View, type DimensionValue } from 'react-native';
import Animated, { Easing, cancelAnimation, makeMutable, useAnimatedStyle, withRepeat, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePathname } from 'expo-router';
import { TABS } from '../navigation/tabs';
import { useTheme } from '../theme/ThemeProvider';

/** One pulse, there and back: dim to full. */
const PULSE_MS = 700;
const DIM = 0.55;

/** One pulse shared by every skeleton that can be seen, run on the UI thread while any can. */
const pulse = makeMutable(DIM);
let pulsing = 0;

/**
 * Stands in for a tab page not opened yet, while it slides in on a swipe (ADR 0042): the page's
 * frame (safe area, `Screen`'s padding), a title, a sub-line and a few cards in `colors.skeleton`,
 * pulsing. Cheap by design: plain views, and one pulse for every skeleton and every block in it, on
 * the UI thread. The tab view keeps a skeleton for every tab not visited yet; only those beside the
 * open tab can slide into view, so only they pulse, and the pulse stops when none does. The real
 * page replaces it once opened.
 */
export function TabSkeleton({ label, index }: { label: string; index: number }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const open = TABS.findIndex((tab) => tab.href === usePathname());
  const beside = open >= 0 && Math.abs(open - index) <= 1;
  useEffect(() => {
    if (!beside) return;
    if (pulsing++ === 0) pulse.value = withRepeat(withTiming(1, { duration: PULSE_MS, easing: Easing.inOut(Easing.quad) }), -1, true);
    return () => {
      if (--pulsing === 0) {
        cancelAnimation(pulse);
        pulse.value = DIM;
      }
    };
  }, [beside]);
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
