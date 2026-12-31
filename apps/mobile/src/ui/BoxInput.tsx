import { useRef, useState, type ReactNode, type ComponentRef, type Ref } from 'react';
import { TextInput, View, type TextInputProps } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { boxButtonPlace, fieldBoxStyle, type BoxLook } from './FieldFrame';
import { fieldTextStyle } from './fieldText';

/** A lone input that its placeholder or a glyph names, with no label above it (a search, a comment): the box every input has, and what stands in it. */
export function BoxInput({ look, error, lead, button, style, ref, ...p }: TextInputProps & { accessibilityLabel: string; look?: BoxLook; error?: boolean; /** Before the text; told whether it is being typed in. */ lead?: (active: boolean) => ReactNode; /** A button at the end, in the middle of one line and in the lower corner of more (`boxButtonPlace`). */ button?: ReactNode; ref?: Ref<ComponentRef<typeof TextInput>> }) {
  const t = useTheme();
  const [focused, setFocused] = useState(false);
  const line = useRef(Infinity);
  const [tall, setTall] = useState(false);
  const state = { active: focused, error, look };
  return (
    <View style={fieldBoxStyle(t, state)}>
      {lead?.(focused)}
      <TextInput
        {...p}
        ref={ref}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        // How high one line is only the phone knows: its text size is not always a plain multiple.
        onContentSizeChange={(e) => {
          const { height } = e.nativeEvent.contentSize;
          line.current = Math.min(line.current, height);
          setTall(height > line.current * 1.3);
        }}
        placeholderTextColor={t.colors.inkMuted}
        selectionColor={t.colors.accent}
        cursorColor={t.colors.accent}
        style={[fieldTextStyle(t), { flex: 1 }, style]}
      />
      {button ? <View style={boxButtonPlace(t, state, tall)}>{button}</View> : null}
    </View>
  );
}
