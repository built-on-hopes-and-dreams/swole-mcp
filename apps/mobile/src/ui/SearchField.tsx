import { useState, type ComponentRef, type Ref } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { fieldBoxStyle, fieldTextStyle } from './FieldFrame';
import { IconButton } from './IconButton';
import { Body } from './Text';

/** Search box in the field style, with no label above it: the glyph says what it is. Clear button once there is text. */
export function SearchField({
  value,
  onChangeText,
  placeholder,
  accessibilityLabel,
  autoFocus,
  ref,
}: {
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
  accessibilityLabel: string;
  autoFocus?: boolean;
  ref?: Ref<ComponentRef<typeof TextInput>>;
}) {
  const t = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={fieldBoxStyle(t, { active: focused })}>
      <Glyph name="search" size={18} color={focused ? t.colors.accent : t.colors.inkMuted} />
      <TextInput
        ref={ref}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        accessibilityLabel={accessibilityLabel}
        autoFocus={autoFocus}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholderTextColor={t.colors.inkMuted}
        selectionColor={t.colors.accent}
        cursorColor={t.colors.accent}
        style={[fieldTextStyle(t), { flex: 1 }]}
      />
      {value ? <IconButton glyph="close" size={16} accessibilityLabel="Clear search" onPress={() => onChangeText('')} /> : null}
    </View>
  );
}

/** A search box that opens the page you search on: it looks like the box, and pressing it goes there. */
export function SearchButton({ label, onPress }: { label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable accessibilityRole="search" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [fieldBoxStyle(t, { look: 'filled' }), { flex: 1 }, pressed && { backgroundColor: t.colors.line }]}>
      <Glyph name="search" size={18} color={t.colors.inkMuted} />
      <Body tone="muted" numberOfLines={1} style={{ flex: 1 }}>{label}</Body>
    </Pressable>
  );
}
