import { useEffect, useState, type ComponentRef, type Ref } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { FIXED_TEXT_MAX } from '../../ui/cellSize';
import { Body } from '../../ui/Text';
import { useTextSpotlight } from '../../ui/focus/textSpotlight';
import { outline } from '../../ui/FieldFrame';

/** The outline's distance from the letters in the header, whose margin is narrow; elsewhere it is wider, clear of the pill's curve. */
const HEADER_GAP = 6;

/**
 * A workout's or template's name, edited in place (workout header, end sheet, template editor). Keeps its own draft so typing is never
 * fighting a store round-trip; every change is passed up (the store debounces the save).
 */
export function WorkoutTitleInput({
  value,
  onChange,
  size = 20,
  ref,
  invalid,
  spotlight,
  placeholder = 'Name this workout',
  label = 'Workout name',
  row,
}: {
  value: string;
  onChange: (name: string) => void;
  size?: number;
  ref?: Ref<ComponentRef<typeof TextInput>>;
  /** Outlines it in danger (e.g. end blocked for a missing name). */
  invalid?: boolean;
  /** FocusDim group lit while focused (the rest of the screen darkens). */
  spotlight?: string;
  placeholder?: string;
  /** Read by screen readers. */
  label?: string;
  /** One line of exactly this height, a name too long for it ending in "…" until it's edited (the workout header's second row). */
  row?: number;
}) {
  const t = useTheme();
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setDraft(value);
  }, [value, focused]);
  const focus = useTextSpotlight(spotlight, { onFocus: () => setFocused(true), onBlur: () => setFocused(false) });
  // A text field can't end in "…" on Android: while it isn't being typed in, its text is drawn over it.
  const cut = row !== undefined && !focused && draft !== '';
  const font = { fontFamily: t.fonts.body, fontWeight: '700', fontSize: size } as const;
  const gap = row === undefined ? t.space.sm + t.space.xs : HEADER_GAP;
  const input = (
    <TextInput
      ref={ref}
      value={draft}
      onChangeText={(v) => {
        setDraft(v);
        onChange(v);
      }}
      onFocus={focus.onFocus}
      onBlur={focus.onBlur}
      placeholder={placeholder}
      placeholderTextColor={invalid ? t.colors.danger : t.colors.inkMuted}
      maxLength={80}
      maxFontSizeMultiplier={row === undefined ? undefined : FIXED_TEXT_MAX}
      returnKeyType="done"
      selectionColor={t.colors.accent}
      cursorColor={t.colors.accent}
      accessibilityLabel={label}
      style={{
        ...font,
        color: cut ? 'transparent' : t.colors.ink,
        ...(row === undefined ? { paddingVertical: 4 } : { height: row, paddingVertical: 0, textAlignVertical: 'center' }),
        // The outline stands clear of the letters, which stay where they are without it.
        marginHorizontal: -gap - t.effects.stroke,
        paddingHorizontal: gap,
        borderWidth: t.effects.stroke,
        borderRadius: t.radius.field,
        borderColor: focused || invalid ? outline(t, { active: focused, error: invalid }) : 'transparent',
      }}
    />
  );
  if (row === undefined) return input;
  return (
    <View>
      {input}
      {cut ? (
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, { justifyContent: 'center' }]}>
          <Body numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX} style={[font, { lineHeight: undefined, color: t.colors.ink }]}>
            {draft}
          </Body>
        </View>
      ) : null}
    </View>
  );
}
