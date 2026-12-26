import { Pressable, View } from 'react-native';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { Label } from './Text';

/**
 * A filter the app suggests but hasn't applied: a plus before its name and
 * never the accent's tint, so it doesn't pass for one you set. Tapping the label applies it; the cross removes the suggestion.
 */
export function SuggestionChip({ label, onApply, onRemove }: { label: string; onApply: () => void; onRemove: () => void }) {
  const t = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'stretch',
        minHeight: 32,
        maxWidth: '100%',
        borderRadius: t.radius.field,
        overflow: 'hidden',
        backgroundColor: t.colors.raised,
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
          flexShrink: 1,
          paddingVertical: 4,
          paddingLeft: 12,
          paddingRight: 4,
          backgroundColor: pressed ? t.colors.line : 'transparent',
        })}
      >
        <Glyph name="plus" size={12} color={t.colors.accent} />
        <Label numberOfLines={1} style={{ color: t.colors.ink, fontWeight: '700', flexShrink: 1 }}>{label}</Label>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Remove suggestion ${label}`}
        hitSlop={4}
        onPress={onRemove}
        style={({ pressed }) => ({
          justifyContent: 'center',
          paddingLeft: 4,
          paddingRight: 8,
          backgroundColor: pressed ? t.colors.line : 'transparent',
        })}
      >
        <Glyph name="close" size={12} color={t.colors.inkMuted} />
      </Pressable>
    </View>
  );
}
