import { useRef, type PropsWithChildren } from 'react';
import { StyleSheet, View } from 'react-native';
import Swipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { Glyph, useTheme } from '../theme/ThemeProvider';

const OPEN_W = 88;

/**
 * Swipe a row left to delete it. The row slides off a red underlay that the finger uncovers
 * progressively; the bin grows in as it passes the threshold. Letting go past it asks `confirm`;
 * "no" slides the row back. Built on gesture-handler's ReanimatedSwipeable
 * (https://docs.swmansion.com/react-native-gesture-handler/docs/components/reanimated_swipeable).
 */
export function SwipeToDelete({
  confirm,
  onDelete,
  enabled = true,
  children,
}: PropsWithChildren<{ confirm: () => Promise<boolean>; onDelete: () => void; enabled?: boolean }>) {
  const t = useTheme();
  const ref = useRef<SwipeableMethods>(null);

  return (
    <View>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.danger }]} />
      <Swipeable
        ref={ref}
        enabled={enabled}
        friction={1}
        rightThreshold={OPEN_W * 0.6}
        overshootRight
        overshootFriction={3}
        childrenContainerStyle={{ backgroundColor: t.colors.canvas }}
        renderRightActions={(progress) => <Bin progress={progress} />}
        onSwipeableOpen={async () => {
          if (await confirm()) onDelete();
          else ref.current?.close();
        }}
      >
        {children}
      </Swipeable>
    </View>
  );
}

function Bin({ progress }: { progress: SharedValue<number> }) {
  const t = useTheme();
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0.2, 0.7], [0, 1], 'clamp'),
    transform: [{ scale: interpolate(progress.value, [0.2, 1, 1.4], [0.6, 1, 1.15], 'clamp') }],
  }));
  return (
    <View style={{ width: OPEN_W, alignItems: 'center', justifyContent: 'center' }} accessibilityElementsHidden>
      <Animated.View style={style}>
        <Glyph name="trash" size={22} color={t.colors.canvas} />
      </Animated.View>
    </View>
  );
}
