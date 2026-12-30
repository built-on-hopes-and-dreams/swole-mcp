import { useState, type RefObject, type ComponentRef } from 'react';
import { Pressable, type View } from 'react-native';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { FieldFrame, fieldTextStyle } from './FieldFrame';
import { useNameColumn, usePlace } from './FormGroup';
import { Body } from './Text';

/** A field whose value is picked on wheels that open over it, never typed (a time, a duration). */
export function PickField({ label, about, hint, error, trailing, shown, empty, boxRef, onOpen }: {
  label: string;
  about?: string;
  hint?: string;
  error?: string | null;
  /** Its name is long: the value stands at the row's end (ui/FieldFrame). */
  trailing?: boolean;
  /** The value in words. */
  shown: string;
  /** There is none yet: `shown` says so, quietly. */
  empty: boolean;
  boxRef: RefObject<ComponentRef<typeof View> | null>;
  /** Opens the wheels; `covered` says while they lie over the field. */
  onOpen: (covered: (on: boolean) => void) => void;
}) {
  const t = useTheme();
  const [isOpen, setOpen] = useState(false);
  const place = usePlace();
  const column = useNameColumn();
  const flex = trailing && place === 'group' && column !== null ? undefined : 1;
  return (
    <FieldFrame label={label} about={about} covered={isOpen} error={error} hint={hint} trailing={trailing} boxRef={boxRef}>
      <Pressable
        onPress={() => onOpen(setOpen)}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${shown}`}
        accessibilityState={{ expanded: isOpen }}
        style={{ flex, flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}
      >
        <Body numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[fieldTextStyle(t, place !== 'none'), { flex, lineHeight: 22, fontVariant: ['tabular-nums'] }, empty && { color: t.colors.inkMuted }]}>
          {shown}
        </Body>
        <Glyph name="timer" size={18} color={isOpen ? t.colors.accent : t.colors.inkMuted} />
      </Pressable>
    </FieldFrame>
  );
}
