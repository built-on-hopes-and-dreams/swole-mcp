import { Pressable } from 'react-native';
import { Glyph, useTheme } from '../theme/ThemeProvider';

/** Square tick box. Checked = solid success fill. Big hit area for sweaty thumbs. */
export function Checkbox({ checked, onPress, label, size = 32 }: { checked: boolean; onPress: () => void; label: string; size?: number }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      style={({ pressed }) => ({
        width: size,
        height: size,
        borderRadius: t.radius.sm,
        borderWidth: 1.5,
        borderColor: checked ? t.colors.success : pressed ? t.colors.ink : t.colors.line,
        backgroundColor: checked ? t.colors.success : pressed ? t.colors.surface : 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
      })}
    >
      {checked ? <Glyph name="check" size={size * 0.62} color={t.colors.onSuccess} /> : null}
    </Pressable>
  );
}
