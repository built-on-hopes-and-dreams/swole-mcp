import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { usePathname } from 'expo-router';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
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
import { PageFoot } from '../PageFoot';
import { Glass } from '../Glass';
import { Label } from '../Text';
import { followPhone, PILL_H, pillAway, pillRests, tabOpened, toTop } from './pill';
import { pillBottom } from './room';

/** What the tabs' navigator hands its bar. The pill is drawn outside the navigator, over the blurred pages, so it goes through here. */
type Bar = Pick<BottomTabBarProps, 'state' | 'emitter'> & { open: BottomTabBarProps['navigateToTab'] };
const bar = createStore<{ now: Bar | null }>(() => ({ now: null }));

/** The navigator's own bar: draws nothing, passes on which tab is open and how to open another. */
export function HandToPill({ state, emitter, open }: Bar) {
  // Before the frame is drawn, so the pill's light is on the tab that this frame shows.
  useLayoutEffect(() => bar.setState({ now: { state, emitter, open } }), [state, emitter, open]);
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

/** A name's size, how much it grows with the phone's text at most, how wide the longest is in its own size ("Dashboard", with the phone's bold text on), and the room it keeps to the next. */
const NAME = 11;
const NAME_GROWS = 1.3;
const LONGEST_NAME = 5;
const APART = 6;
/** One size for all five names: grown with the phone's text, and never past the one at which the longest still stands clear of the next. */
export const nameSize = (fontScale: number, cell: number) => Math.min(NAME * Math.min(fontScale, NAME_GROWS), cell ? (cell - APART) / LONGEST_NAME : Infinity);
/** How long the pages may take to follow a tap, ms. Taps that cancel out change no page, so nothing else ends the wait. */
const CATCHING_UP = 1000;
/** The light behind the open tab's icon: a lying capsule, narrower where the buttons are. */
const LIGHT_H = 30;
export const lightWidth = (cell: number) => Math.min(LIGHT_H * 1.8, cell - APART);

export function Pill({ over, badges, state, emitter, open }: Bar & { over: BlurTarget; badges: Partial<Record<TabName, number>> }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const bottom = pillBottom(insets.bottom, t.space.sm);
  const [width, setWidth] = useState(0);
  const rests = useStore(pillRests, (s) => s.away);
  const cell = width / state.routes.length;
  const { fontScale } = useWindowDimensions();
  const name = nameSize(fontScale, cell);
  // The tab asked for a moment ago, until it is the open one: a tap that comes before the pages have caught up is not one on the open tab.
  const heading = useRef<{ key: string; at: number } | null>(null);
  const here = state.routes[state.index]!.key;
  useLayoutEffect(() => {
    if (heading.current?.key === here) heading.current = null;
  }, [here]);
  // Far enough that its shadow is gone too.
  const gone = PILL_H + bottom + t.space.xl;
  const moving = useAnimatedStyle(() => ({ transform: [{ translateY: pillAway.value * gone }] }), [gone]);
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: bottom + PILL_H, justifyContent: 'flex-end' }}>
      {/* The page is gone behind the phone's own buttons and under the pill's foot, with the pill or without. */}
      <PageFoot always />
      {/* Its name changes as it comes to rest, so that React draws it there (`pillRests`). */}
      <Animated.View nativeID={rests ? 'pill-away' : 'pill'} style={[{ marginHorizontal: t.space.sm + t.space.xs, marginBottom: bottom }, moving]}>
        <Glass over={over} style={{ height: PILL_H }}>
          {/* More of the surface than a header's glass: five names have to read over any page. */}
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: t.radius.pill, backgroundColor: withAlpha(t.colors.surface, t.effects.pillFill) }]} />
          <View accessibilityRole="tablist" onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ flex: 1, flexDirection: 'row', margin: t.space.xs }}>
            {width ? state.routes.map((route, i) => {
              const tab = TABS.find((x) => x.name === route.name);
              if (!tab) throw new Error(`No button for tab route "${route.name}"; add it to navigation/tabs.ts.`);
              return (
                <TabButton
                  key={route.name}
                  label={tab.label}
                  glyph={tab.glyph}
                  badge={badges[tab.name] ?? 0}
                  open={state.index === i}
                  size={name}
                  light={lightWidth(cell)}
                  onPress={() => {
                    const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                    if (event.defaultPrevented) return;
                    // On the open tab it is the way back to the top, and nothing else.
                    const asked = heading.current && Date.now() - heading.current.at < CATCHING_UP ? heading.current.key : here;
                    if (asked === route.key) return toTop(tab.name);
                    heading.current = { key: route.key, at: Date.now() };
                    open(route.key);
                  }}
                />
              );
            }) : null}
          </View>
        </Glass>
      </Animated.View>
    </View>
  );
}

/**
 * Its light is its own, drawn in the same frame in which its icon and name take the color, and never on its way from another tab
 * (a light that slid across lit the tabs between, and stood on one tab while the next one's name was lit already).
 */
function TabButton({ label, glyph, badge, open, size, light, onPress }: { label: string; /** Its name's, px, already grown with the phone's text. */ size: number; /** Its light's width. */ light: number; glyph: GlyphSlot; /** Count of things waiting in this section; 0 shows nothing. */ badge: number; open: boolean; onPress: () => void }) {
  const t = useTheme();
  const color = open ? t.colors.accent : t.colors.ink;
  return (
    <Pressable accessibilityRole="tab" accessibilityLabel={badge ? `${label}, ${badge} new` : label} accessibilityState={{ selected: open }} onPress={onPress} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 }}>
      <View style={{ width: light, height: LIGHT_H, alignItems: 'center', justifyContent: 'center' }}>
        {open ? <Light /> : null}
        <View>
          <Glyph name={glyph} size={22} color={color} />
          {badge ? <CountDot count={badge} style={{ top: -6, right: -12 }} /> : null}
        </View>
      </View>
      <Label numberOfLines={1} allowFontScaling={false} style={{ fontSize: size, lineHeight: size * t.type.boldLeading, fontWeight: '700', color }}>
        {label}
      </Label>
    </Pressable>
  );
}

/** Opens from its middle in a moment, in its place. */
function Light() {
  const t = useTheme();
  const open = useSharedValue(0.6);
  useEffect(() => {
    open.value = withTiming(1, { duration: t.motion.fast });
  }, [open, t.motion.fast]);
  const look = useAnimatedStyle(() => ({ transform: [{ scaleX: open.value }] }));
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: t.radius.pill, backgroundColor: t.colors.accentSoft }, look]} />;
}
