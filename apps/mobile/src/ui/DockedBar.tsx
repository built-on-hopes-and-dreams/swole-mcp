import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeProvider';
import { glow } from './energy';
import { useOnPill } from './pill/useOnPill';

/** How tall a docked bar is: the screens under it leave this much room. */
export const DOCKED_BAR_HEIGHT = 60;

/**
 * A bar that floats over the bottom of the main screens for something going on now (a running workout, an update),
 * outlined in the accent with its glow (ADR 0032). One at a time; where it stands is `useBottomSpace`'s to say.
 */
export function DockedBar({ bottom, onPill, label, onPress, children }: { bottom: number; /** It stands on the tabs' pill: down into its place while that is away, never out of sight. */ onPill: boolean; /** Read out for the whole bar. */ label: string; onPress: () => void; children: ReactNode }) {
  const t = useTheme();
  const moving = useOnPill(onPill);
  return (
    // The buttons in a bar are its neighbours, not its children, so a screen reader reaches them.
    <Animated.View
      style={[{
        position: 'absolute',
        left: t.space.md,
        right: t.space.md,
        bottom,
        height: DOCKED_BAR_HEIGHT,
        borderRadius: t.radius.lg,
        backgroundColor: t.colors.surface,
        borderWidth: t.effects.stroke,
        borderColor: t.colors.accent,
        ...glow(t, 'md'),
      }, moving]}
    >
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={({ pressed }) => ({ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: t.radius.lg, backgroundColor: pressed ? t.colors.raised : 'transparent' })}
      />
      <View pointerEvents="box-none" style={{ flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: t.space.md, gap: t.space.md }}>
        {children}
      </View>
    </Animated.View>
  );
}
