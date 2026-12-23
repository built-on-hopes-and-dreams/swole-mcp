import { useEffect, useState, type ReactNode } from 'react';
import { View, type DimensionValue } from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useIsFocused, useNavigation, useRoute } from 'expo-router';
import { tabLabel, type TabName } from '../navigation/tabs';
import { useTheme } from '../theme/ThemeProvider';

/** One pulse, there and back: dim to full. */
const PULSE_MS = 700;
const DIM = 0.55;

/**
 * A tab page's content (ADR 0044). Every tab is drawn at launch with its own header (its real
 * title) and this in place of its content, so opening one always lands on the page's title over a
 * skeleton, never a blank page. The content draws a frame after the tab is first focused (the frame
 * lets the switch itself paint before the content mounts) and stays drawn. The tab selected at
 * launch draws its content straight away, even under a screen opened on top of it.
 */
export function TabBody({ tab, children }: { tab: TabName; children: ReactNode }) {
  const focused = useIsFocused();
  const navigation = useNavigation();
  const route = useRoute();
  const [ready, setReady] = useState(() => {
    const tabs = navigation.getState();
    if (!tabs) throw new Error('TabBody belongs in a tab page');
    return focused || tabs.routes[tabs.index].key === route.key;
  });
  useEffect(() => {
    if (ready || !focused) return;
    const frame = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(frame);
  }, [focused, ready]);
  return ready ? children : <TabSkeleton tab={tab} pulses={focused} />;
}

/**
 * The content of a tab page not opened yet, laid out as that page's content is, in
 * `colors.skeleton` and pulsing (ADR 0003, 0044). Cheap by design: plain views, and a
 * pulse on the UI thread only while its tab is open and drawing its content.
 */
function TabSkeleton({ tab, pulses }: { tab: TabName; pulses: boolean }) {
  const t = useTheme();
  const pulse = useSharedValue(DIM);
  useEffect(() => {
    if (!pulses) return;
    pulse.value = withRepeat(withTiming(1, { duration: PULSE_MS, easing: Easing.inOut(Easing.quad) }), -1, true);
    return () => cancelAnimation(pulse);
  }, [pulses, pulse]);
  const style = useAnimatedStyle(() => ({ opacity: pulse.value }));
  const block = (width: DimensionValue, height: number, radius = t.radius.md) => <View style={{ width, height, borderRadius: radius, backgroundColor: t.colors.skeleton }} />;
  const label = <View style={{ width: '35%', height: 14, borderRadius: t.radius.sm, backgroundColor: t.colors.skeleton }} />;
  const section = (children: ReactNode, top = true) => <View style={{ gap: t.space.sm, marginTop: top ? t.space.xl : 0 }}>{children}</View>;

  return (
    <Animated.View accessible accessibilityRole="progressbar" accessibilityLabel={`Loading ${tabLabel(tab)}`} style={style}>
      {tab === 'index' ? (
        <>
          {block('100%', 56)}
          {section(
            <>
              {label}
              {block('100%', 72)}
            </>,
          )}
          {section(<View style={{ width: '100%', aspectRatio: 1, borderRadius: t.radius.md, backgroundColor: t.colors.skeleton }} />)}
        </>
      ) : tab === 'library' ? (
        <View style={{ gap: t.space.xl }}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={{ gap: t.space.sm }}>
              {label}
              <View style={{ flexDirection: 'row', gap: t.space.md, overflow: 'hidden' }}>
                {block('43%', 150)}
                {block('43%', 150)}
                {block('43%', 150)}
              </View>
            </View>
          ))}
        </View>
      ) : tab === 'progress' ? (
        <View style={{ gap: t.space.sm }}>
          {label}
          <View style={{ flexDirection: 'row', gap: t.space.md, overflow: 'hidden' }}>
            {block('78%', 170)}
            {block('78%', 170)}
          </View>
        </View>
      ) : tab === 'network' ? (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm, marginBottom: t.space.md }}>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <View key={i}>{block(36, 36, t.radius.sm)}</View>
            ))}
          </View>
          <View style={{ gap: t.space.md }}>
            {block('100%', 180)}
            {block('100%', 180)}
          </View>
        </>
      ) : (
        // Lifestyle: the day's arrows, then the Food, Sleep and Body cards (lifestyle 2.10).
        <View style={{ gap: t.space.lg }}>
          {block('100%', t.size.skeleton.dayBar, t.radius.sm)}
          {block('100%', t.size.skeleton.foodCard)}
          {block('100%', t.size.skeleton.card)}
          {block('100%', t.size.skeleton.card)}
        </View>
      )}
    </Animated.View>
  );
}
