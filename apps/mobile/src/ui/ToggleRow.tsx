import { Pressable, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Checkbox } from './Checkbox';
import { Body, Label } from './Text';

/**
 * One on/off setting in a hairline list (NavList): name, one line of detail, tick box. The whole
 * row toggles. `locked` shows a setting that is always on, with no box to untick.
 */
export function ToggleRow({
  label,
  detail,
  checked,
  onToggle,
  locked,
}: {
  label: string;
  detail?: string;
  checked: boolean;
  onToggle?: () => void;
  locked?: string;
}) {
  const t = useTheme();
  const body = (
    <View style={{ flex: 1, gap: 4 }}>
      <Body weight="700">{label}</Body>
      {detail ? <Label>{detail}</Label> : null}
    </View>
  );
  const row = { flexDirection: 'row', alignItems: 'center', gap: t.space.md, paddingVertical: t.space.md, borderBottomWidth: 1, borderColor: t.colors.line } as const;
  if (locked || !onToggle)
    return (
      <View style={row} accessible accessibilityLabel={[label, detail, locked].filter(Boolean).join(', ')}>
        {body}
        {locked ? <Label>{locked}</Label> : null}
      </View>
    );
  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={[label, detail].filter(Boolean).join(', ')}
      style={({ pressed }) => [row, { backgroundColor: pressed ? t.colors.surface : 'transparent' }]}
    >
      {body}
      {/* The row is the one control screen readers see; the box is its tick. */}
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Checkbox checked={checked} onPress={onToggle} label={label} />
      </View>
    </Pressable>
  );
}
