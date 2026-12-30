import { Pressable, View } from 'react-native';
import { Glyph, useTheme } from '../../theme/ThemeProvider';

/** Back, in the bar of a page that keeps its own (the running workout, a template being edited). */
export function BarBack({ label, width, height, onPress }: { label: string; width: number; height: number; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({ width, height, alignItems: 'center', justifyContent: 'center', borderRadius: t.radius.sm, backgroundColor: pressed ? t.colors.raised : 'transparent' })}
    >
      {/* The theme's down chevron, turned to point left. */}
      <View style={{ transform: [{ rotate: '90deg' }] }}>
        <Glyph name="chevron.down" size={20} color={t.colors.ink} />
      </View>
    </Pressable>
  );
}
