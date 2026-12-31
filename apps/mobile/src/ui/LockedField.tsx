import { Pressable, View } from 'react-native';
import { haptic } from '../lib/haptics';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { useTooltip } from './float/Tooltip';
import { FieldLine, FieldText, VALUE_FILLS } from './FieldLine';
import { GroupRow, usePlace } from './FormGroup';
import { Body } from './Text';

/**
 * Something that can't be changed here (ADR 0073): plain text with a lock, never a greyed-out input. Holding
 * the lock shows why, above the finger, until it lifts; the screen itself carries no rule.
 */
export function LockedField({ label, value, why }: { label: string; value: string; why: string }) {
  const t = useTheme();
  return (
    <GroupRow control>
      <FieldLine name={<Body>{label}</Body>}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
          <View style={VALUE_FILLS} accessible accessibilityLabel={`${label}: ${value}`}>
            <FieldText quiet>{value}</FieldText>
          </View>
          <Lock what={label} why={why} />
        </View>
      </FieldLine>
    </GroupRow>
  );
}

const LOCK = 44;
const LOCK_MARK = 18;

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
