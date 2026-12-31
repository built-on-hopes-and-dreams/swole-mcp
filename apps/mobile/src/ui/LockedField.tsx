import { Pressable, View } from 'react-native';
import { haptic } from '../lib/haptics';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { useTooltip } from './float/Tooltip';
import { FIELD_PAD } from './FieldFrame';
import { GroupRow, useNameColumn, usePlace } from './FormGroup';
import { Body, Label } from './Text';

/**
 * Something that can't be changed here (ADR 0073): plain text with a lock, never a greyed-out input. Holding
 * the lock shows why, above the finger, until it lifts; the screen itself carries no rule.
 */
export function LockedField({ label, value, why }: { label: string; value: string; why: string }) {
  const t = useTheme();
  const column = useNameColumn();
  const grouped = usePlace() === 'group';
  const beside = grouped && column !== null;
  const row = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
      <View style={beside ? { flex: 1, flexDirection: 'row', alignItems: 'center', gap: t.space.sm, paddingVertical: t.space.sm } : { flex: 1, gap: t.space.xxs, paddingVertical: grouped ? t.space.sm : 0 }} accessible accessibilityLabel={`${label}: ${value}`}>
        {beside ? <Body style={{ width: column }}>{label}</Body> : <Label>{label}</Label>}
        {/* In a group its text starts where an input's does. */}
        <Body tone={beside ? 'muted' : 'ink'} style={beside ? { flex: 1, paddingLeft: FIELD_PAD } : { fontSize: t.type.cardValue, lineHeight: 24 }}>{value}</Body>
      </View>
      <Lock what={label} why={why} />
    </View>
  );
  return <GroupRow control>{row}</GroupRow>;
}

const LOCK = 44;
const LOCK_MARK = 16;

/** The lock itself: hold it for the reason. A screen reader hears the reason at once. */
export function Lock({ what, why }: { what: string; why: string }) {
  const t = useTheme();
  const tip = useTooltip(why);
  // In a row of a group its mark ends where the row's text does, and its touch area adds nothing to the row's height.
  const grouped = usePlace() !== 'none';
  return (
    <View ref={tip.ref} collapsable={false} style={grouped ? { marginRight: (LOCK_MARK - LOCK) / 2, marginVertical: -t.space.sm } : undefined}>
      <Pressable
        accessibilityRole="image"
        accessibilityLabel={`${what} is locked. ${why}`}
        delayLongPress={200}
        onLongPress={() => {
          haptic('card');
          tip.show();
        }}
        onPressOut={tip.hide}
        style={({ pressed }) => ({ width: LOCK, height: LOCK, alignItems: 'center', justifyContent: 'center', borderRadius: t.radius.pill, backgroundColor: pressed ? t.colors.raised : 'transparent' })}
      >
        <Glyph name="lock" size={LOCK_MARK} color={t.colors.inkMuted} />
      </Pressable>
    </View>
  );
}
