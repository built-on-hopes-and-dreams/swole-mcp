import { useState, type RefObject, type ComponentRef } from 'react';
import { Pressable, type View } from 'react-native';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { FieldFrame } from './FieldFrame';
import { FieldText, VALUE_FILLS } from './FieldLine';
import { Label } from './Text';

/** A field whose value is picked in something that opens on it (a time, a duration, a day). */
export function PickField({ label, about, hint, error, glyph = 'timer', aside, shown, empty, boxRef, onOpen }: {
  label: string;
  about?: string;
  hint?: string;
  error?: string | null;
  glyph?: GlyphSlot;
  /** Said quietly before it (the age a date of birth makes). */
  aside?: string;
  /** The value in words. */
  shown: string;
  /** There is none yet: `shown` says so, quietly. */
  empty: boolean;
  boxRef?: RefObject<ComponentRef<typeof View> | null>;
  /** Opens it; `covered` says while it lies over the field. */
  onOpen: (covered: (on: boolean) => void) => void;
}) {
  const t = useTheme();
  const [isOpen, setOpen] = useState(false);
  return (
    <FieldFrame label={label} about={about} covered={isOpen} error={error} hint={hint} boxRef={boxRef}>
      <Pressable
        onPress={() => onOpen(setOpen)}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${shown}${aside ? `, ${aside}` : ''}`}
        accessibilityState={{ expanded: isOpen }}
        style={{ ...VALUE_FILLS, flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}
      >
        <FieldText quiet={empty} style={{ fontVariant: ['tabular-nums'] }}>
          {aside ? <Label>{`${aside}   `}</Label> : null}
          {shown}
        </FieldText>
        <Glyph name={glyph} size={18} color={isOpen ? t.colors.accent : t.colors.inkMuted} />
      </Pressable>
    </FieldFrame>
  );
}
