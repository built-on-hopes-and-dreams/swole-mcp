import { useEffect } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { SlideInUp, SlideOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from 'zustand';
import { useTheme } from '../../theme/ThemeProvider';
import { Body, Label } from '../Text';
import { glow } from '../energy';
import { NOTICE_MS, notices } from './notices';

/**
 * Draws the first notice in the queue over everything, under the status bar. It slides down,
 * stays for its time and slides away; a tap runs its action or dismisses it. Whoever posts a notice
 * announces it to screen readers (a newly mounted view is not reliably read as a live region).
 */
export function NoticeHost() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const n = useStore(notices, (s) => s.queue[0]);
  useEffect(() => {
    if (!n) return;
    const id = setTimeout(() => notices.dismiss(n.key), n.ttlMs ?? NOTICE_MS);
    return () => clearTimeout(id);
  }, [n]);
  // The frame stays mounted so the last notice can slide away when the queue empties.
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0, paddingTop: insets.top + t.space.sm, paddingHorizontal: t.space.md }}>
      {n ? (
        <Animated.View key={n.seq} entering={SlideInUp.duration(t.motion.base)} exiting={SlideOutUp.duration(t.motion.base)}>
          <Pressable
            onPress={() => {
              n.onPress?.();
              notices.dismiss(n.key);
            }}
            accessibilityRole="alert"
            accessibilityLabel={n.accessibilityLabel ?? [n.title, n.body].filter(Boolean).join('. ')}
            accessibilityHint={n.onPress ? undefined : 'Dismisses'}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: t.space.md,
              paddingVertical: t.space.md,
              paddingHorizontal: t.space.md,
              borderRadius: t.radius.md,
              borderWidth: t.effects.stroke,
              borderColor: t.colors.accent,
              backgroundColor: pressed ? t.colors.raised : t.colors.surface,
              ...glow(t, 'md'),
            })}
          >
            {n.lead ? <View>{n.lead}</View> : null}
            <View style={{ flex: 1, gap: 2 }}>
              <Body weight="700" numberOfLines={1}>
                {n.title}
              </Body>
              {n.body ? (
                <Label tone="muted" numberOfLines={2}>
                  {n.body}
                </Label>
              ) : null}
            </View>
          </Pressable>
        </Animated.View>
      ) : null}
    </View>
  );
}
