import { Pressable, View } from 'react-native';
import { haptic } from '../lib/haptics';
import { useTheme } from '../theme/ThemeProvider';
import { FIXED_TEXT_MAX } from './cellSize';
import { GroupRow, usePlace } from './FormGroup';
import { controlRadius, inner, tuck } from './nest';
import { Label } from './Text';

/**
 * One of a few short choices, side by side in one row (days shown, the unit system). A rounded track, the
 * chosen one a pill in it. In a card (`inCard`; `top` when it opens the card) or a group's row the track is tucked
 * into the corners (ui/nest).
 */
export function Segmented<V extends string | number>({
  label,
  options,
  value,
  onChange,
  inCard,
  inSheet,
}: {
  label: string;
  /** `says`: what a screen reader hears when the short label is not enough. */
  options: readonly { value: V; label: string; says?: string }[];
  value: V;
  onChange: (value: V) => void;
  inCard?: boolean | 'top';
  /** Straight on a sheet, whose colour a track of its own would be lost in. */
  inSheet?: boolean;
}) {
  const t = useTheme();
  const inRow = usePlace() === 'group';
  const radius = controlRadius(t);
  const frame = {
    borderRadius: radius,
    backgroundColor: inCard || inRow || inSheet ? t.colors.canvas : t.colors.surface,
    padding: t.space.xs,
    marginHorizontal: inCard || inRow ? tuck(t) : 0,
    marginTop: inCard === 'top' ? tuck(t) : inRow ? t.space.nest - t.space.sm : 0,
    marginBottom: inRow ? t.space.nest - t.space.sm : 0,
  };
  const track = (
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
            borderRadius: inner(radius, t.space.xs),
            backgroundColor: o.value === value ? t.colors.accentSoft : pressed ? t.colors.raised : 'transparent',
          })}
        >
          <Label tone={o.value === value ? 'accent' : 'muted'} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={FIXED_TEXT_MAX} style={{ fontWeight: '700' }}>{o.label}</Label>
        </Pressable>
      ))}
    </View>
  );
  return <GroupRow control>{track}</GroupRow>;
}
