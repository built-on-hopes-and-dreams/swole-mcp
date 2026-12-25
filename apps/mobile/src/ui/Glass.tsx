import type { PropsWithChildren } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { useTheme } from '../theme/ThemeProvider';
import type { BlurTarget } from './backdrop/Backdrop';

/** Android blurs what is under a view from version 12 on. Below it, words would show through sharp, so the glass is solid there. */
const BLURS = Platform.OS !== 'android' || Platform.Version >= 31;

/**
 * Smoky glass, for the few controls that float over a page and never for the page's own content: what scrolls
 * under it is blurred and darkened, with a thin rim lit from above. `over` is the `BlurTargetView` that holds
 * what it floats over; the glass is drawn after it and outside it.
 */
export function Glass({ over, style, children }: PropsWithChildren<{ over: BlurTarget; style?: StyleProp<ViewStyle> }>) {
  const t = useTheme();
  const round = { borderRadius: t.radius.pill } as const;
  return (
    <View style={[round, { boxShadow: `0 8px 24px ${t.colors.scrim}` }, style]}>
      {BLURS ? (
        <BlurView blurTarget={over} blurMethod="dimezisBlurViewSdk31Plus" intensity={t.effects.glassBlur} tint="dark" style={[StyleSheet.absoluteFill, round, { overflow: 'hidden' }]} />
      ) : (
        <View style={[StyleSheet.absoluteFill, round, { backgroundColor: t.colors.surface }]} />
      )}
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, round, { backgroundColor: t.colors.glass, backgroundImage: `linear-gradient(180deg, ${t.colors.glass}, transparent)`, borderWidth: t.effects.hairline, borderColor: t.colors.glassEdge }]}
      />
      {children}
    </View>
  );
}
