import { Pressable, View } from 'react-native';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { Label } from './Text';

/**
 * A filter the app suggests but hasn't applied: a dashed outline, so it never passes for one you
 * set. Tapping the label applies it; the cross removes the suggestion.
 */
export function SuggestionChip({ label, onApply, onRemove }: { label: string; onApply: () => void; onRemove: () => void }) {
  const t = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        height: 32,
        borderRadius: t.radius.sm,
        borderWidth: t.effects.stroke,
        borderStyle: 'dashed',
        borderColor: t.colors.edge,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Apply suggested filter ${label}`}
        hitSlop={4}
        onPress={onApply}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          height: '100%',
          paddingLeft: 10,
          paddingRight: 4,
          borderTopLeftRadius: t.radius.sm,
          borderBottomLeftRadius: t.radius.sm,
          backgroundColor: pressed ? t.colors.raised : 'transparent',
        })}
      >
        <Glyph name="plus" size={12} color={t.colors.inkMuted} />
        <Label style={{ color: t.colors.inkMuted, letterSpacing: 1, fontWeight: '700' }}>{label}</Label>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Remove suggestion ${label}`}
        hitSlop={4}
        onPress={onRemove}
        style={({ pressed }) => ({
          height: '100%',
          justifyContent: 'center',
          paddingLeft: 4,
          paddingRight: 8,
          borderTopRightRadius: t.radius.sm,
          borderBottomRightRadius: t.radius.sm,
          backgroundColor: pressed ? t.colors.raised : 'transparent',
        })}
      >
        <Glyph name="close" size={12} color={t.colors.inkMuted} />
      </Pressable>
    </View>
  );
}
