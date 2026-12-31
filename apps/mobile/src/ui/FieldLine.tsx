import { createContext, use, useState, type ComponentRef, type PropsWithChildren, type ReactNode, type Ref } from 'react';
import { Pressable, TextInput, View, type LayoutChangeEvent, type PressableProps, type TextInputProps, type TextProps } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { fieldTextStyle } from './fieldText';
import { usePlace } from './FormGroup';
import { Body } from './Text';

/** Whether a field's value stands at its row's end, beside its name. */
const AtEndContext = createContext(false);

/**
 * A field as a row of a group: its name on the left, its value at the row's end with everything the name leaves. A value
 * that doesn't fit there whole (a long email, large text) goes under the name, over the row's full width, and starts where the name does.
 */
export function FieldLine({ name, children }: PropsWithChildren<{ name: ReactNode }>) {
  const t = useTheme();
  const [under, setUnder] = useState(false);
  const place = (e: LayoutChangeEvent) => setUnder(e.nativeEvent.layout.x < 1);
  return (
    <AtEndContext value={!under}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: t.space.md }}>
        <View style={{ flexShrink: 1, paddingVertical: t.space.sm }}>{name}</View>
        <View onLayout={place} style={{ flexGrow: 1, flexShrink: 1, minWidth: LEAST_W }}>{children}</View>
      </View>
    </AtEndContext>
  );
}
/** Room for a finger on a value of a letter or two. */
const LEAST_W = 72;

/** What stands in a value's box takes all of it, and at least its own words, so the row knows whether they fit. Nothing inside it may grow in turn: a part that grows is measured as wide as there is room, and would always go under the name. */
const FILLS = { flexGrow: 1, flexShrink: 1 } as const;

/** A value that is pressed (a list, wheels, a sheet opens), or one with a mark of its own (a lock): the words, then the mark at the row's end. */
export function FieldValue({ onPress, children, ...p }: PropsWithChildren<Omit<PressableProps, 'style' | 'children'>>) {
  const t = useTheme();
  const style = { ...FILLS, flexDirection: 'row', alignItems: 'center', gap: t.space.sm, justifyContent: use(AtEndContext) ? 'flex-end' : 'space-between' } as const;
  return onPress ? <Pressable accessibilityRole="button" {...p} onPress={onPress} style={style}>{children}</Pressable> : <View style={style}>{children}</View>;
}

/** A field's value in words. `whole`: one that has no place to break (an email): on one line, smaller where even the full row is too narrow. */
export function FieldText({ quiet, whole, style, ...p }: TextProps & { /** There is none yet, or it can't be changed here. */ quiet?: boolean; whole?: boolean }) {
  const t = useTheme();
  const atEnd = use(AtEndContext);
  return <Body {...(whole ? { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.5 } : null)} {...p} style={[fieldTextStyle(t, usePlace() !== 'none'), { flexShrink: 1 }, { lineHeight: 22, textAlign: atEnd ? 'right' : 'left' }, quiet && { color: t.colors.inkMuted }, style]} />;
}

/** A field's value that is typed. */
export function FieldInput({ style, ref, ...p }: TextInputProps & { ref?: Ref<ComponentRef<typeof TextInput>> }) {
  const t = useTheme();
  const atEnd = use(AtEndContext);
  return (
    <TextInput
      placeholderTextColor={t.colors.inkMuted}
      selectionColor={t.colors.accent}
      cursorColor={t.colors.accent}
      {...p}
      ref={ref}
      style={[fieldTextStyle(t, usePlace() !== 'none'), FILLS, { textAlign: atEnd ? 'right' : 'left' }, style]}
    />
  );
}
