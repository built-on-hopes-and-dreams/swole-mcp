import { Pressable, View } from 'react-native';
import { haptic } from '../lib/haptics';
import { useTheme } from '../theme/ThemeProvider';
import { Label } from './Text';

/**
 * One of a few short choices, side by side in one row (days shown, the unit system). A rounded track, the
 * chosen one a pill in it; `inCard`: the track is cut into the card it lies on.
 */
export function Segmented<V extends string | number>({
  label,
  options,
  value,
  onChange,
  inCard,
}: {
  label: string;
  /** `says`: what a screen reader hears when the short label is not enough. */
  options: readonly { value: V; label: string; says?: string }[];
  value: V;
  onChange: (value: V) => void;
  inCard?: boolean;
}) {
  const t = useTheme();
  const frame = { borderRadius: t.radius.pill, backgroundColor: inCard ? t.colors.canvas : t.colors.surface, padding: t.space.xs };
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: 'row', ...frame }}>
      {options.map((o) => (
        <Pressable
          key={o.value}
          accessibilityRole="radio"
          accessibilityState={{ checked: o.value === value }}
          accessibilityLabel={o.says ?? o.label}
          hitSlop={4}
          onPress={() => {
            if (o.value === value) return;
            haptic('go');
            onChange(o.value);
          }}
          style={({ pressed }) => ({
            flex: 1,
            minHeight: 36,
            paddingVertical: t.space.sm,
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: t.radius.pill,
            backgroundColor: o.value === value ? t.colors.accentSoft : pressed ? t.colors.raised : 'transparent',
          })}
        >
          <Label tone={o.value === value ? 'accent' : 'muted'} style={{ fontWeight: '700' }}>{o.label}</Label>
        </Pressable>
      ))}
    </View>
  );
}
