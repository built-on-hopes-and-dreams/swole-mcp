import { useState, type ComponentRef, type Ref } from 'react';
import { TextInput, View } from 'react-native';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { fieldBoxStyle, fieldTextStyle } from './FieldFrame';
import { IconButton } from './IconButton';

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
        style={[fieldTextStyle(t), { flex: 1, fontSize: 18 }]}
      />
      {value ? <IconButton glyph="close" size={16} accessibilityLabel="Clear search" onPress={() => onChangeText('')} /> : null}
    </View>
  );
}
