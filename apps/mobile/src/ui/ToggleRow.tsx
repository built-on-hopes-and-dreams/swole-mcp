import { Pressable, View } from 'react-native';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { CHECKBOX, Checkbox } from './Checkbox';
import { RowLine, usePlace } from './FormGroup';
import { InfoButton } from './InfoButton';
import { LOCK, Lock } from './LockedField';
import { rowHeight, textPad, tuckEnd } from './nest';
import { Body, Label } from './Text';

/**
 * One on/off setting in a list (NavList): name, tick box. The whole row toggles. `about` puts what
 * it means behind an ⓘ; `detail` stays in view, for what someone must read before agreeing (what an agent
 * may do). `locked` is a setting nobody can change: a lock in place of the box, its reason on holding it.
 */
export function ToggleRow({
  label,
  detail,
  about,
  checked,
  onToggle,
  locked,
}: {
  label: string;
  detail?: string;
  about?: string;
  checked: boolean;
  onToggle?: () => void;
  /** Why it can't be changed. */
  locked?: string;
}) {
  const t = useTheme();
  const grouped = usePlace() === 'group';
  const body = (
    <View style={{ flex: 1, gap: t.space.xxs, paddingVertical: grouped ? textPad(t) : t.space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
        <Body weight={grouped ? '500' : '700'} style={{ flexShrink: 1 }}>{label}</Body>
        {about ? <InfoButton title={label} about={[{ text: about }]} /> : null}
      </View>
      {detail ? <Label>{detail}</Label> : null}
    </View>
  );
  const row = { flexDirection: 'row', alignItems: 'center', gap: t.space.md, minHeight: grouped ? rowHeight(t) : 48, paddingHorizontal: grouped ? t.space.md : 0 } as const;
  if (locked || !onToggle)
    return (
      <View style={row}>
        {grouped ? <RowLine /> : null}
        {body}
        {locked ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', marginRight: grouped ? tuckEnd(t, LOCK) : 0 }}>
            <View accessible accessibilityLabel={`${label}: ${checked ? 'on' : 'off'}`}>
              <Glyph name={checked ? 'check' : 'close'} size={16} color={checked ? t.colors.accent : t.colors.inkMuted} />
            </View>
            <Lock what={label} why={locked} />
          </View>
        ) : null}
      </View>
    );
  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={[label, detail].filter(Boolean).join(', ')}
      style={({ pressed }) => [row, { backgroundColor: pressed ? t.colors.raised : 'transparent' }]}
    >
      {grouped ? <RowLine /> : null}
      {body}
      {/* The row is the one control screen readers see; the box is its tick. */}
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={grouped ? { marginRight: tuckEnd(t, CHECKBOX) } : undefined}>
        <Checkbox checked={checked} onPress={onToggle} label={label} />
      </View>
    </Pressable>
  );
}
