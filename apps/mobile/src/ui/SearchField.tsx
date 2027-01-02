import type { ComponentRef, Ref } from 'react';
import { Pressable, type TextInput } from 'react-native';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { BoxInput } from './BoxInput';
import { fieldBoxStyle } from './FieldFrame';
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
  return (
    <BoxInput
      ref={ref}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      accessibilityLabel={accessibilityLabel}
      autoFocus={autoFocus}
      maxLength={200}
      autoCorrect={false}
      autoCapitalize="none"
      returnKeyType="search"
      lead={(active) => <Glyph name="search" size={18} color={active ? t.colors.accent : t.colors.inkMuted} />}
      button={value ? <IconButton glyph="close" size={16} accessibilityLabel="Clear search" onPress={() => onChangeText('')} /> : null}
    />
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
