import { useState, type ReactNode, type ComponentRef, type Ref } from 'react';
import { TextInput, View, type TextInputProps, type ViewStyle } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { fieldBoxStyle, fieldTextStyle, type BoxLook } from './FieldFrame';

/** A lone input that its placeholder or a glyph names, with no label above it (a search, a comment): the box every input has, and what stands in it. */
export function BoxInput({ look, error, lead, end, box, style, ref, ...p }: TextInputProps & { accessibilityLabel: string; look?: BoxLook; error?: boolean; /** Before the text; told whether it is being typed in. */ lead?: (active: boolean) => ReactNode; end?: ReactNode; box?: ViewStyle; ref?: Ref<ComponentRef<typeof TextInput>> }) {
  const t = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={[fieldBoxStyle(t, { active: focused, error, look }), box]}>
      {lead?.(focused)}
      <TextInput
        {...p}
        ref={ref}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholderTextColor={t.colors.inkMuted}
        selectionColor={t.colors.accent}
        cursorColor={t.colors.accent}
        style={[fieldTextStyle(t), { flex: 1 }, style]}
      />
      {end}
    </View>
  );
}
