import { Pressable, View } from 'react-native';
import { haptic } from '../lib/haptics';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { useTooltip } from './float/Tooltip';
import { Body, Label } from './Text';

/**
 * Something that can't be changed here (ADR 0073): plain text with a lock, never a greyed-out input. Holding
 * the lock shows why, above the finger, until it lifts; the screen itself carries no rule.
 */
export function LockedField({ label, value, why }: { label: string; value: string; why: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
      <View style={{ flex: 1, gap: t.space.xxs }} accessible accessibilityLabel={`${label}: ${value}`}>
        <Label>{label}</Label>
        <Body style={{ fontSize: 18, lineHeight: 24 }}>{value}</Body>
      </View>
      <Lock what={label} why={why} />
    </View>
  );
}

/** The lock itself: hold it for the reason. A screen reader hears the reason at once. */
export function Lock({ what, why }: { what: string; why: string }) {
  const t = useTheme();
  const tip = useTooltip(why);
  return (
    <View ref={tip.ref} collapsable={false}>
      <Pressable
        accessibilityRole="image"
        accessibilityLabel={`${what} is locked. ${why}`}
        delayLongPress={200}
        onLongPress={() => {
          haptic('card');
          tip.show();
        }}
        onPressOut={tip.hide}
        style={({ pressed }) => ({ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: t.radius.pill, backgroundColor: pressed ? t.colors.raised : 'transparent' })}
      >
        <Glyph name="lock" size={16} color={t.colors.inkMuted} />
      </Pressable>
    </View>
  );
}
