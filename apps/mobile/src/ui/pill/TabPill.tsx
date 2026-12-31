import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { usePathname } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import type { MaterialTopTabBarProps } from 'expo-router/js-top-tabs';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { withAlpha, type GlyphSlot } from '@swole/shared';
import { haptic } from '../../lib/haptics';
import { TABS, type TabName } from '../../navigation/tabs';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import type { BlurTarget } from '../backdrop/Backdrop';
import { CountDot } from '../CountDot';
import { edgeFade } from '../energy';
import { Glass } from '../Glass';
import { Label } from '../Text';
import { followPhone, PILL_H, pillAway, pillRests, tabOpened, toTop } from './pill';
import { pillBottom } from './room';

/** What the tabs' navigator hands its bar. The pill is drawn outside the navigator, over the blurred pages, so it goes through here. */
type Bar = Pick<MaterialTopTabBarProps, 'state' | 'emitter' | 'jumpTo'>;
const bar = createStore<{ now: Bar | null }>(() => ({ now: null }));

/** The navigator's own bar: draws nothing, passes on which tab is open and how to open another. */
export function HandToPill({ state, emitter, jumpTo }: Bar) {
  // Before the frame is drawn, so the pill's light is on the tab that this frame shows.
  useLayoutEffect(() => bar.setState({ now: { state, emitter, jumpTo } }), [state, emitter, jumpTo]);
  return null;
}

/**
 * The app's five tabs on one floating piece of glass (ADR 0106): it goes when the page is scrolled down, and comes back on the way up, at
 * the top, and whenever another thing opens or closes. The light is on the tab the navigator says is open and on nothing else.
 */
export function TabPill({ over, badges }: { over: BlurTarget; badges: Partial<Record<TabName, number>> }) {
  const now = useStore(bar, (s) => s.now);
  const path = usePathname();
  const index = now?.state.index ?? null;
  useEffect(followPhone, []);
  const open = index === null ? null : (now!.state.routes[index]!.name as TabName);
  useEffect(() => void (open && tabOpened(open)), [open, path]);
  // Another section opened: a tap, Back, or a link.
  const shown = useRef(index);
  useEffect(() => {
    if (shown.current !== null && shown.current !== index) haptic('go');
    shown.current = index;
  }, [index]);
  return now ? <Pill over={over} badges={badges} {...now} /> : null;
}

export function Pill({ over, badges, state, emitter, jumpTo }: Bar & { over: BlurTarget; badges: Partial<Record<TabName, number>> }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const bottom = pillBottom(insets.bottom, t.space.sm);
  const [width, setWidth] = useState(0);
  const rests = useStore(pillRests, (s) => s.away);
  const cell = width / state.routes.length;
  const at = useSharedValue(state.index);
  useEffect(() => {
    at.value = withTiming(state.index, { duration: t.motion.base });
  }, [at, state.index, t.motion.base]);
  const light = useAnimatedStyle(() => ({ transform: [{ translateX: at.value * cell }] }), [cell]);
  // Far enough that its shadow is gone too.
  const gone = PILL_H + bottom + t.space.xl;
  const moving = useAnimatedStyle(() => ({ transform: [{ translateY: pillAway.value * gone }] }), [gone]);
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: bottom + PILL_H, justifyContent: 'flex-end' }}>
      {/* The page fades out behind the phone's own buttons, with the pill or without. */}
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: insets.bottom + t.space.lg, ...edgeFade(t, 'bottom') }} />
      {/* Its name changes as it comes to rest, so that React draws it there (`pillRests`). */}
      <Animated.View nativeID={rests ? 'pill-away' : 'pill'} style={[{ marginHorizontal: t.space.sm + t.space.xs, marginBottom: bottom }, moving]}>
        <Glass over={over} style={{ height: PILL_H }}>
          {/* More of the surface than a header's glass: five names have to read over any page. */}
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: t.radius.pill, backgroundColor: withAlpha(t.colors.surface, t.effects.pillFill) }]} />
          <View accessibilityRole="tablist" onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ flex: 1, flexDirection: 'row', margin: t.space.xs }}>
            {width ? <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, bottom: 0, left: 0, width: cell, borderRadius: t.radius.pill, backgroundColor: t.colors.accentSoft }, light]} /> : null}
            {state.routes.map((route, i) => {
              const tab = TABS.find((x) => x.name === route.name);
              if (!tab) throw new Error(`No button for tab route "${route.name}"; add it to navigation/tabs.ts.`);
              return (
                <TabButton
                  key={route.name}
                  label={tab.label}
                  glyph={tab.glyph}
                  badge={badges[tab.name] ?? 0}
                  open={state.index === i}
                  onPress={() => {
                    const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                    if (event.defaultPrevented) return;
                    // On the open tab it is the way back to the top, and nothing else.
                    if (state.index === i) toTop(tab.name);
                    else jumpTo(route.key);
                  }}
                />
              );
            })}
          </View>
        </Glass>
      </Animated.View>
    </View>
  );
}

function TabButton({ label, glyph, badge, open, onPress }: { label: string; glyph: GlyphSlot; /** Count of things waiting in this section; 0 shows nothing. */ badge: number; open: boolean; onPress: () => void }) {
  const t = useTheme();
  const color = open ? t.colors.accent : t.colors.ink;
  return (
    <Pressable accessibilityRole="tab" accessibilityLabel={badge ? `${label}, ${badge} new` : label} accessibilityState={{ selected: open }} onPress={onPress} style={({ pressed }) => ({ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, opacity: pressed ? t.effects.held : 1 })}>
      <View>
        <Glyph name={glyph} size={22} color={color} />
        {badge ? <CountDot count={badge} style={{ top: -6, right: -12 }} /> : null}
      </View>
      <Label numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.2} style={{ fontSize: t.type.caption, fontWeight: '700', color, paddingHorizontal: 2 }}>
        {label}
      </Label>
    </Pressable>
  );
}
