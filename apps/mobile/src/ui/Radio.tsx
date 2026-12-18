import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

/**
 * The radio mark: a ring, filled at its centre when chosen. Its size is the theme's `type.mark`
 * and its ring the theme's stroke, so every choice list draws the same small mark (ADR 0045).
 */
export function Radio({ on }: { on: boolean }) {
  const t = useTheme();
  const size = t.type.mark;
  const dot = size - 4 * t.effects.stroke;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: t.effects.stroke,
        borderColor: on ? t.colors.accent : t.colors.edge,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {on ? <View style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: t.colors.accent }} /> : null}
    </View>
  );
}
