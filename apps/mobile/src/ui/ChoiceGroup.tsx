import { Pressable, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Body, Display, Label } from './Text';

export interface Choice<V extends string> {
  value: V;
  label: string;
  /** One-line example, e.g. "kg · cm · km". */
  detail?: string;
}

/**
 * A few big, mutually exclusive tiles (radio group). The selected tile takes the accent rule and
 * a filled index marker; numbering keeps the poster look and reads well to screen readers.
 */
export function ChoiceGroup<V extends string>({
  label,
  value,
  choices,
  onChange,
}: {
  label: string;
  value: V | null;
  choices: readonly Choice<V>[];
  onChange: (value: V) => void;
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
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            style={({ pressed }) => ({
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
            <Display size={20} tone={selected ? 'accent' : 'muted'} style={{ width: 40 }}>
              {String(i + 1).padStart(2, '0')}
            </Display>
            <View style={{ flex: 1, gap: 2 }}>
              <Body weight="700" style={{ fontSize: 18 }}>{c.label}</Body>
              {c.detail ? <Label tone={selected ? 'ink' : 'muted'}>{c.detail}</Label> : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
