import { Pressable, View } from 'react-native';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { Radio } from './Radio';
import { Body, Display, Label } from './Text';

export interface Choice<V extends string> {
  value: V;
  label: string;
  /** One-line example, e.g. "kg · cm · km". */
  detail?: string;
  /** Drawn in place of the tile's number (Only me's lock, Friends, Everyone's globe). */
  glyph?: GlyphSlot;
  /** A short tag beside the label ("Your default"). */
  tag?: string;
}

/**
 * Mutually exclusive choices (radio group), one compact row each: the glyph or number that leads
 * it, its label with an optional tag and one-line detail, and the radio mark at its end. Every
 * mark is the theme's `type.mark`, so a list fits a phone's sheet beside long labels (ADR 0039,
 * 0045). The chosen row takes the accent outline and soft fill.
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
    <View style={{ gap: t.space.sm }} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Label>{label}</Label>
      {choices.map((c, i) => {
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
              gap: t.space.sm,
              paddingVertical: t.space.sm,
              paddingHorizontal: t.space.md,
              borderWidth: t.effects.stroke,
              borderColor: selected ? t.colors.accent : t.colors.edge,
              backgroundColor: pressed ? t.colors.raised : selected ? t.colors.accentSoft : 'transparent',
              borderRadius: t.radius.sm,
            })}
          >
            <View style={{ minWidth: t.space.lg, alignItems: 'center' }}>
              {c.glyph ? (
                <Glyph name={c.glyph} size={t.type.mark} color={selected ? t.colors.accent : t.colors.inkMuted} />
              ) : (
                <Display size={t.type.mark} tone={selected ? 'accent' : 'muted'}>
                  {String(i + 1).padStart(2, '0')}
                </Display>
              )}
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: t.space.sm }}>
                <Body weight="700">{c.label}</Body>
                {c.tag ? <Label tone={selected ? 'accent' : 'muted'}>{c.tag}</Label> : null}
              </View>
              {c.detail ? <Label tone={selected ? 'ink' : 'muted'}>{c.detail}</Label> : null}
            </View>
            <Radio on={selected} />
          </Pressable>
        );
      })}
    </View>
  );
}
