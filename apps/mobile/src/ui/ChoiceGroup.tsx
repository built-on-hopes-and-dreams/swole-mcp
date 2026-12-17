import { Pressable, View } from 'react-native';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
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
 * A few big, mutually exclusive tiles (radio group). The selected tile takes the accent rule and
 * a filled index marker; numbering keeps the poster look and reads well to screen readers. A choice
 * with a glyph shows it in place of its number. Each tile ends in a radio mark (ADR 0039).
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
              gap: t.space.md,
              paddingVertical: t.space.md,
              paddingHorizontal: t.space.md,
              borderWidth: t.effects.stroke,
              borderColor: selected ? t.colors.accent : t.colors.edge,
              backgroundColor: pressed ? t.colors.raised : selected ? t.colors.accentSoft : 'transparent',
              borderRadius: t.radius.sm,
            })}
          >
            {c.glyph ? (
              <View style={{ width: 40, alignItems: 'center' }}>
                <Glyph name={c.glyph} size={24} color={selected ? t.colors.accent : t.colors.inkMuted} />
              </View>
            ) : (
              <Display size={20} tone={selected ? 'accent' : 'muted'} style={{ width: 40 }}>
                {String(i + 1).padStart(2, '0')}
              </Display>
            )}
            <View style={{ flex: 1, gap: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
                <Body weight="700" style={{ fontSize: 18 }}>{c.label}</Body>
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

/** The round mark at a choice's end: a ring, filled at its centre when chosen. */
function Radio({ on }: { on: boolean }) {
  const t = useTheme();
  const size = 22;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: on ? t.colors.accent : t.colors.edge, alignItems: 'center', justifyContent: 'center' }}>
      {on ? <View style={{ width: size / 2, height: size / 2, borderRadius: size / 4, backgroundColor: t.colors.accent }} /> : null}
    </View>
  );
}
