import { Pressable, View } from 'react-native';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { Radio } from './Radio';
import { RowLine } from './FormGroup';
import { Section } from './Section';
import { rowHeight, textPad } from './nest';
import { Body, Label } from './Text';

export interface Choice<V extends string> {
  value: V;
  label: string;
  /** One-line example, e.g. "kg · cm · km". */
  detail?: string;
  /** Leads the row (Only me's lock, Friends, Everyone's globe). */
  glyph?: GlyphSlot;
  /** A short tag beside the label ("Your default"). */
  tag?: string;
}

/**
 * Mutually exclusive choices (radio group), a row each in one group under their name: the glyph
 * that leads it, its label with an optional tag and one-line detail, and the radio mark at its end (ADR 0045, 0074).
 */
export function ChoiceGroup<V extends string>({
  label,
  value,
  choices,
  onChange,
  disabled = false,
}: {
  label: string;
  value: V | null;
  choices: readonly Choice<V>[];
  onChange: (value: V) => void;
  disabled?: boolean;
}) {
  const t = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Section title={label}>
      {choices.map((c) => {
        const selected = c.value === value;
        return (
          <Pressable
            key={c.value}
            onPress={() => onChange(c.value)}
            disabled={disabled}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected, disabled }}
            style={({ pressed }) => ({
              opacity: disabled ? 0.45 : 1,
              flexDirection: 'row',
              alignItems: 'center',
              gap: t.space.md,
              minHeight: rowHeight(t),
              paddingVertical: textPad(t),
              paddingHorizontal: t.space.md,
              backgroundColor: pressed ? t.colors.raised : 'transparent',
            })}
          >
            <RowLine />
            {c.glyph ? <Glyph name={c.glyph} size={t.type.mark} color={selected ? t.colors.accent : t.colors.inkMuted} /> : null}
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: t.space.sm }}>
                <Body weight="500">{c.label}</Body>
                {c.tag ? <Label tone={selected ? 'accent' : 'muted'}>{c.tag}</Label> : null}
              </View>
              {c.detail ? <Label tone={selected ? 'ink' : 'muted'}>{c.detail}</Label> : null}
            </View>
            <Radio on={selected} />
          </Pressable>
        );
      })}
      </Section>
    </View>
  );
}
