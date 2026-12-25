import { useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { FieldFrame, fieldTextStyle } from './FieldFrame';
import { useKeyboardsGone } from './keyboard/useKeyboardsGone';
import { useOpenPicker, type PickerOption } from './picker/PickerHost';
import { SetMark } from './SetMark';
import { Body, Label } from './Text';

/**
 * Choose one of a few options. Tapping opens the shared picker layer exactly over this field:
 * the rest of the screen blurs, the label stays sharp, the current value is highlighted.
 */
export function SelectField<V extends string>({
  label,
  value,
  options,
  onChange,
  placeholder = 'Choose',
  error,
  hint,
  about,
  right,
  filled,
}: {
  label: string;
  value: V | null;
  options: readonly PickerOption<V>[];
  onChange: (value: V) => void;
  placeholder?: string;
  about?: string;
  error?: string | null;
  hint?: string;
  /** At the end of the label row (an info button). */
  right?: ReactNode;
  /** A filled box instead of the underline. */
  filled?: boolean;
}) {
  const t = useTheme();
  const open = useOpenPicker();
  const keyboardsGone = useKeyboardsGone();
  const labelRef = useRef<ComponentRef<typeof View>>(null);
  const boxRef = useRef<ComponentRef<typeof View>>(null);
  const [isOpen, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);

  const show = async () => {
    await keyboardsGone();
    labelRef.current?.measureInWindow((lx, ly, lw, lh) =>
      boxRef.current?.measureInWindow((x, y, width, height) => {
        setOpen(true);
        open<V>({
          label,
          labelRect: { x: lx, y: ly, width: lw, height: lh },
          anchor: { x, y, width, height },
          options,
          selected: value,
          onSelect: onChange,
          onClose: () => setOpen(false),
        });
      }),
    );
  };

  return (
    <FieldFrame label={label} about={about} active={isOpen} error={error} hint={hint} right={right} filled={filled} labelRef={labelRef} boxRef={boxRef}>
      <Pressable
        onPress={() => void show()}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${current?.label ?? placeholder}`}
        accessibilityState={{ expanded: isOpen }}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}
      >
        {current?.mark ? <SetMark mark={current.mark.text} color={current.mark.color} size={24} /> : null}
        <Body style={[fieldTextStyle(t), { flex: 1 }, filled && { fontSize: 18, fontWeight: '700' }, !current && { color: t.colors.inkMuted }]} numberOfLines={1}>
          {current?.label ?? placeholder}
        </Body>
        {current?.detail ? <Label tone="ink">{current.detail}</Label> : null}
        <Glyph name="chevron.down" size={18} color={isOpen ? t.colors.accent : t.colors.inkMuted} />
      </Pressable>
    </FieldFrame>
  );
}
