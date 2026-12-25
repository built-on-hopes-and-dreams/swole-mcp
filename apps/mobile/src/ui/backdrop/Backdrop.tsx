import type { ComponentRef, ReactNode, RefObject } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';
import Animated, { useAnimatedStyle, withTiming, type SharedValue } from 'react-native-reanimated';
import { useTheme } from '../../theme/ThemeProvider';
import { useOverAnother } from './layers';

export type BlurTarget = RefObject<ComponentRef<typeof View> | null>;

/**
 * The one layer drawn behind anything that sits over the app. Two looks:
 * - `dim`: the theme scrim covers the app (dropdowns, wheels, menus, drawers).
 * - `blur`: the app behind is blurred (reordering). Pass `blurTarget`, a `BlurTargetView` that
 *   holds the content to blur and not this layer (expo-blur on Android:
 *   https://docs.expo.dev/versions/latest/sdk/blur-view/). `dimezisBlurViewSdk31Plus` blurs with
 *   RenderEffect on Android 12+ and shows only the tint below that.
 * `dim` and `blur` together give the dialog look. How strong each is, is the theme's (`colors.scrim`,
 * `effects.backdropBlur`), and the page stays readable behind them (ADR 0077). Over another backdrop the scrim
 * counts for half (`effects.scrimOver`), so a list open in a sheet doesn't darken the page twice. Opacity follows `progress` (0..1) on the UI
 * thread, so it appears and clears with the layer's own animation. With `onPress`, a tap on it
 * closes the layer; without, touches pass through.
 */
export function Backdrop({
  progress,
  dim = false,
  blurTarget,
  onPress,
  closeOnPressIn = false,
  live = true,
  children,
}: {
  progress: SharedValue<number>;
  dim?: boolean;
  blurTarget?: BlurTarget;
  onPress?: () => void;
  /** Also fire `onPress` the moment the finger lands (it then fires again on release: make it idempotent). */
  closeOnPressIn?: boolean;
  /** False while the screen it belongs to is covered by another, so it no longer counts as a layer. */
  live?: boolean;
  children?: ReactNode;
}) {
  const t = useTheme();
  const style = useAnimatedStyle(() => ({ opacity: progress.value }));
  const over = useOverAnother(live && dim);
  // Eased: the layer under it may close while this one is opening.
  const share = useAnimatedStyle(() => ({ opacity: withTiming(over ? t.effects.scrimOver : 1, { duration: t.motion.base }) }));
  return (
    <Animated.View pointerEvents={onPress ? 'auto' : 'none'} style={[StyleSheet.absoluteFill, style]}>
      {blurTarget ? <BlurView blurTarget={blurTarget} blurMethod="dimezisBlurViewSdk31Plus" intensity={t.effects.backdropBlur} tint={t.scheme} style={StyleSheet.absoluteFill} /> : null}
      {dim ? <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.scrim }, share]} /> : null}
      {onPress ? (
        <Pressable
          style={StyleSheet.absoluteFill}
          // Screen readers activate with a press, never a press-in, so onPress stays.
          onPress={onPress}
          onPressIn={closeOnPressIn ? onPress : undefined}
          accessibilityRole="button"
          accessibilityLabel="Close"
        />
      ) : null}
      {children}
    </Animated.View>
  );
}
