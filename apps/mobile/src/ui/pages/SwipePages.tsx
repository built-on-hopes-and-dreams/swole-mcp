import { useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useTheme } from '../../theme/ThemeProvider';
import { useKeyboardsGone } from '../keyboard/useKeyboardsGone';
import { draggedOffset, settledPage } from './settle';

/**
 * A sideways drag turns the page after this much; up or down past `UP_DOWN` first, it is the page's own
 * scroll (which starts by itself at Android's 8). Equal, since a thumb's swipe slants.
 */
const SIDEWAYS = 16;
const UP_DOWN = 16;
/** Touches that start this close to the screen's sides are Android's back gesture's. */
const EDGE = 24;

/**
 * Pages side by side under text tabs (`ui/Tabs`), turned by a sideways swipe or by the tab (ADR 0066).
 * Each page scrolls by itself, so it keeps its place; a page draws once it is open or next to the open one
 * (`ready` holds the neighbours back while a screen slides in) and stays drawn.
 *
 * The pan claims a drag only once it is clearly sideways, so one that starts on anything in a page (a
 * photo, a card) still scrolls it. A box in a page with a sideways swipe of its own (MuscleSummary) claims
 * its drags sooner, at 12, and so keeps them.
 */
export function SwipePages<K extends string>({ pages, value, onChange, ready = true }: { pages: readonly { key: K; render: () => ReactNode }[]; value: K; onChange: (key: K) => void; ready?: boolean }) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const keyboardsGone = useKeyboardsGone();
  const open = pages.findIndex((p) => p.key === value);
  const count = pages.length;
  const [width, setWidth] = useState(0);
  // Set while rendering, as React allows for state that follows props: a page once drawn stays drawn.
  const [drawn, setDrawn] = useState<ReadonlySet<K>>(new Set());
  const due = pages.filter((p, i) => (i === open || (ready && Math.abs(i - open) === 1)) && !drawn.has(p.key));
  if (due.length) setDrawn(new Set([...drawn, ...due.map((p) => p.key)]));

  const w = useSharedValue(0);
  const at = useSharedValue(open);
  const x = useSharedValue(0);
  // How far the finger had gone, and the strip with it, when the drag was claimed: it moves on from there.
  const from = useSharedValue(0);
  // Where the finger came down. The gesture counts its own distance only from the moment it is claimed, and on a
  // busy phone a whole quick swipe can arrive as one move: by that count it went nowhere.
  const down = useSharedValue(0);
  const spring = { ...t.motion.spring, overshootClamping: true };
  // A new width (rotation) places the strip at once; a tab pressed, or a change from outside, slides it.
  useEffect(() => {
    w.value = width;
    x.value = -at.value * width;
  }, [width, w, x, at]);
  useEffect(() => {
    if (at.value === open) return;
    at.value = open;
    x.value = reduce ? -open * w.value : withSpring(-open * w.value, spring);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const typingEnds = () => void keyboardsGone();
  const turned = (i: number) => pages[i] && pages[i].key !== value && onChange(pages[i].key);
  const pan = usePanGesture({
    enabled: width > 0 && count > 1,
    activeOffsetX: [-SIDEWAYS, SIDEWAYS],
    failOffsetY: [-UP_DOWN, UP_DOWN],
    hitSlop: { left: -EDGE, right: -EDGE },
    onBegin: (e) => {
      'worklet';
      down.value = e.absoluteX;
    },
    onActivate: (e) => {
      'worklet';
      from.value = e.translationX - (x.value + at.value * w.value);
      scheduleOnRN(typingEnds);
    },
    onUpdate: (e) => {
      'worklet';
      x.value = draggedOffset({ at: at.value, count, dragged: e.translationX - from.value, width: w.value });
    },
    // Also when the system takes the touch away: the strip never stops between two pages.
    onDeactivate: (e) => {
      'worklet';
      const to = settledPage({ at: at.value, count, dragged: e.absoluteX - down.value, velocity: e.velocityX, width: w.value });
      at.value = to;
      x.value = reduce ? -to * w.value : withSpring(-to * w.value, spring);
      scheduleOnRN(turned, to);
    },
  });
  const strip = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  return (
    <GestureDetector gesture={pan}>
      <View style={{ flex: 1, overflow: 'hidden' }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {width > 0 ? (
          <Animated.View style={[{ flex: 1, flexDirection: 'row', width: width * count }, strip]}>
            {pages.map((p, i) => (
              // Only the open page is there for a screen reader.
              <View key={p.key} style={{ width }} accessibilityElementsHidden={i !== open} importantForAccessibility={i === open ? 'auto' : 'no-hide-descendants'}>
                {drawn.has(p.key) ? p.render() : null}
              </View>
            ))}
          </Animated.View>
        ) : null}
      </View>
    </GestureDetector>
  );
}
