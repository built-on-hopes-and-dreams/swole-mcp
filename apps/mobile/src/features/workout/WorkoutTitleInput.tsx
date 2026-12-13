import { useEffect, useState, type ComponentRef, type Ref } from 'react';
import { TextInput } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { useTextSpotlight } from '../../ui/focus/textSpotlight';

/**
 * The workout's name, edited in place (header, end sheet). Keeps its own draft so typing is never
 * fighting a store round-trip; every change is passed up (the store debounces the save).
 */
export function WorkoutTitleInput({
  value,
  onChange,
  size = 20,
  ref,
  invalid,
  spotlight,
}: {
  value: string;
  onChange: (name: string) => void;
  size?: number;
  ref?: Ref<ComponentRef<typeof TextInput>>;
  /** Draws the underline in danger (e.g. end blocked for a missing name). */
  invalid?: boolean;
  /** FocusDim group lit while focused (the rest of the screen darkens). */
  spotlight?: string;
}) {
  const t = useTheme();
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setDraft(value);
  }, [value, focused]);
  const focus = useTextSpotlight(spotlight, { onFocus: () => setFocused(true), onBlur: () => setFocused(false) });
  return (
    <TextInput
      ref={ref}
      value={draft}
      onChangeText={(v) => {
        setDraft(v);
        onChange(v);
      }}
      onFocus={focus.onFocus}
      onBlur={focus.onBlur}
      placeholder="Name this workout"
      placeholderTextColor={invalid ? t.colors.danger : t.colors.inkMuted}
      maxLength={80}
      returnKeyType="done"
      selectionColor={t.colors.accent}
      cursorColor={t.colors.accent}
      accessibilityLabel="Workout name"
      style={{
        fontFamily: t.fonts.body,
        fontWeight: '700',
        fontSize: size,
        color: t.colors.ink,
        paddingVertical: 4,
        paddingHorizontal: 0,
        borderBottomWidth: 1.5,
        borderColor: invalid ? t.colors.danger : focused ? t.colors.accent : 'transparent',
      }}
    />
  );
}
