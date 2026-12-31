import { useEffect } from 'react';
import { AccessibilityInfo } from 'react-native';
import { usePathname } from 'expo-router';
import Animated, { SlideInDown, SlideOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from 'zustand';
import { useTheme } from '../../theme/ThemeProvider';
import { Body } from '../Text';
import { TextButton } from '../TextButton';
import { glow } from '../energy';
import { isTabPath } from '../../navigation/tabs';
import { useOnPill } from '../pill/useOnPill';
import { dockRoom, useOverlayInset } from '../overlayInset';
import { SNACK_MS, snackbar } from './snackbar';

/**
 * Draws the snackbar over everything at the bottom, above the keypad's and the workout bar's place, and a page's dock:
 * what happened, and Undo. It slides up, stays for its time and slides away; Undo runs and closes it.
 */
export function SnackbarHost() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const overlay = useOverlayInset();
  const dock = useStore(dockRoom);
  const moving = useOnPill(isTabPath(usePathname()));
  const s = useStore(snackbar, (x) => x.snack);
  useEffect(() => {
    if (!s) return;
    AccessibilityInfo.announceForAccessibility(`${s.message}. Undo available`);
    const id = setTimeout(() => snackbar.dismiss(s.seq), s.ttlMs ?? SNACK_MS);
    return () => clearTimeout(id);
  }, [s]);
  return (
    <Animated.View pointerEvents="box-none" style={[{ position: 'absolute', left: 0, right: 0, bottom: Math.max(insets.bottom, overlay, dock) + t.space.md, paddingHorizontal: t.space.md }, moving]}>
      {s ? (
        <Animated.View
          key={s.seq}
          entering={SlideInDown.duration(t.motion.base)}
          exiting={SlideOutDown.duration(t.motion.base)}
          accessibilityLiveRegion="polite"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: t.space.md,
            paddingVertical: t.space.sm,
            paddingLeft: t.space.md,
            paddingRight: t.space.sm,
            borderRadius: t.radius.lg,
            borderWidth: t.effects.stroke,
            borderColor: t.colors.edge,
            backgroundColor: t.colors.raised,
            ...glow(t, 'sm'),
          }}
        >
          <Body weight="500" numberOfLines={2} style={{ flex: 1 }}>
            {s.message}
          </Body>
          <TextButton
            label="Undo"
            onPress={() => {
              snackbar.dismiss(s.seq);
              void s.undo();
            }}
            accessibilityLabel={`Undo: ${s.message}`}
          />
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}
