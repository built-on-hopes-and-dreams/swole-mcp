import type { ComponentRef, ReactNode, RefObject } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { useTheme } from '../../theme/ThemeProvider';

export type BlurTarget = RefObject<ComponentRef<typeof View> | null>;

/**
 * The one layer drawn behind anything that sits over the app. Two looks:
 * - `dim`: the theme scrim covers the app (inputs, dropdowns, popovers).
 * - `blur`: the app behind is blurred (reordering). Pass `blurTarget`, a `BlurTargetView` that
 *   holds the content to blur and not this layer (expo-blur on Android:
 *   https://docs.expo.dev/versions/latest/sdk/blur-view/). `dimezisBlurViewSdk31Plus` blurs with
 *   RenderEffect on Android 12+ and shows only the tint below that.
 * `dim` and `blur` together give the dialog look. Opacity follows `progress` (0..1) on the UI
 * thread, so it appears and clears with the layer's own animation. With `onPress`, a tap on it
 * closes the layer; without, touches pass through.
 */
export function Backdrop({
  progress,
  dim = false,
  blurTarget,
  onPress,
  closeOnPressIn = false,
  children,
}: {
  progress: SharedValue<number>;
  dim?: boolean;
  blurTarget?: BlurTarget;
  onPress?: () => void;
  /** Also fire `onPress` the moment the finger lands (it then fires again on release: make it idempotent). */
  closeOnPressIn?: boolean;
  children?: ReactNode;
}) {
  const t = useTheme();
  const style = useAnimatedStyle(() => ({ opacity: progress.value }));
  return (
    <Animated.View pointerEvents={onPress ? 'auto' : 'none'} style={[StyleSheet.absoluteFill, style]}>
      {blurTarget ? <BlurView blurTarget={blurTarget} blurMethod="dimezisBlurViewSdk31Plus" intensity={45} tint={t.scheme} style={StyleSheet.absoluteFill} /> : null}
      {onPress ? (
        <Pressable
          style={[StyleSheet.absoluteFill, dim && { backgroundColor: t.colors.scrim }]}
          // Screen readers activate with a press, never a press-in, so onPress stays.
          onPress={onPress}
          onPressIn={closeOnPressIn ? onPress : undefined}
          accessibilityLabel="Close"
        />
      ) : dim ? (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.scrim }]} />
      ) : null}
      {children}
    </Animated.View>
  );
}
