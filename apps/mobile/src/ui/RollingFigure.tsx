import { useEffect, useRef } from 'react';
import { PixelRatio, Text, View, type TextStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeProvider';
import { columnsOf, nextPlace, rollTime } from './roll';
import { figureLineHeight } from './Text';

const STRIP = '0\n1\n2\n3\n4\n5\n6\n7\n8\n9\n0';
const LINES = 11;

/**
 * A number whose digits roll to a new value, as on a jackpot machine: each digit that changes in a column of its own, landing from left to
 * right, while the unit stands still. It is laid out as its final text from the first frame, so nothing around it moves. With reduced
 * motion it simply changes. What it says to a screen reader is up to the part around it: this one is silent.
 */
export function RollingFigure({ text, size }: { text: string; /** Its size on this screen, px: already grown with the phone's text size and fitted (see `Figure`). */ size: number }) {
  const t = useTheme();
  // The phone rounds a line up to whole pixels. A line of just that many, written a little short, is the same in a digit's column of eleven as in one.
  const pixels = PixelRatio.get();
  const line = Math.ceil(figureLineHeight(t, size) * pixels) / pixels;
  const look: TextStyle = { fontFamily: t.fonts.display, fontWeight: '900', fontSize: size, letterSpacing: size * t.type.figure.tracking, lineHeight: line - 0.25 / pixels, color: t.colors.ink, includeFontPadding: false };
  return (
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ flexDirection: 'row' }}>
      {columnsOf(text).map((c) =>
        c.digit === null ? (
          <Text key={c.key} allowFontScaling={false} style={look}>
            {c.char}
          </Text>
        ) : (
          <Column key={c.key} digit={c.digit} order={c.order} line={line} look={look} />
        ),
      )}
    </View>
  );
}

function Column({ digit, order, line, look }: { digit: number; order: number; line: number; look: TextStyle }) {
  const still = useReducedMotion();
  const at = useSharedValue(still ? digit : 0);
  const goes = useRef(still ? digit : 0);
  const shown = useRef<number | null>(null);
  useEffect(() => {
    if (shown.current === digit) return;
    shown.current = digit;
    goes.current = still ? digit : nextPlace(goes.current, digit);
    at.value = still ? digit : withTiming(goes.current, { duration: rollTime(order), easing: Easing.out(Easing.cubic) });
  }, [at, digit, order, still]);
  const strip = useAnimatedStyle(() => ({ transform: [{ translateY: -(at.value % 10) * line }] }), [line]);
  return (
    <View>
      {/* The digit it lands on gives the column its width. */}
      <Text allowFontScaling={false} style={[look, { opacity: 0 }]}>
        {digit}
      </Text>
      {/* A little wider than a narrow digit, so the ones rolling by are whole. */}
      <View style={{ position: 'absolute', top: 0, bottom: 0, left: -line / 4, right: -line / 4, overflow: 'hidden' }}>
        {/* As tall as all its lines: a text in a box one line high would draw only that one. */}
        <Animated.View style={[{ position: 'absolute', top: 0, left: 0, right: 0, height: LINES * line }, strip]}>
          <Text allowFontScaling={false} style={[look, { textAlign: 'center' }]}>
            {STRIP}
          </Text>
        </Animated.View>
      </View>
    </View>
  );
}
