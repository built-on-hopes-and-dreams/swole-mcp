import { Pressable, View } from 'react-native';
import { haptic } from '../lib/haptics';
import { useTheme } from '../theme/ThemeProvider';
import { Label } from './Text';

/**
 * One of a few short choices, side by side in one row (days shown, the unit system). `attached` draws it as
 * the top strip of the card it belongs to; alone it has its own frame.
 */
export function Segmented<V extends string | number>({
  label,
  options,
  value,
  onChange,
  attached,
}: {
  label: string;
  /** `says`: what a screen reader hears when the short label is not enough. */
  options: readonly { value: V; label: string; says?: string }[];
  value: V;
  onChange: (value: V) => void;
  attached?: boolean;
}) {
  const t = useTheme();
  const line = { borderColor: t.colors.line };
  const frame = attached ? { borderBottomWidth: t.effects.hairline } : { borderWidth: t.effects.hairline, borderRadius: t.radius.sm, overflow: 'hidden' as const };
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: 'row', ...frame, ...line }}>
      {options.map((o, i) => (
        <Pressable
          key={o.value}
          accessibilityRole="radio"
          accessibilityState={{ checked: o.value === value }}
          accessibilityLabel={o.says ?? o.label}
          onPress={() => {
            if (o.value === value) return;
            haptic('go');
            onChange(o.value);
          }}
          style={({ pressed }) => ({
            flex: 1,
            minHeight: 44,
            paddingVertical: t.space.sm,
            alignItems: 'center',
            justifyContent: 'center',
            borderLeftWidth: i ? t.effects.hairline : 0,
            ...line,
            backgroundColor: o.value === value ? t.colors.accentSoft : pressed ? t.colors.raised : 'transparent',
          })}
        >
          <Label tone={o.value === value ? 'accent' : 'muted'} style={{ fontWeight: '700' }}>{o.label}</Label>
        </Pressable>
      ))}
    </View>
  );
}
