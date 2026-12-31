import type { ComponentProps } from 'react';
import { View } from 'react-native';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { ValueCell } from '../../ui/SettingRow';
import { GroupRow } from '../../ui/FormGroup';
import { IconButton } from '../../ui/IconButton';
import { NumberCell } from '../../ui/NumberCell';
import { Body, Label } from '../../ui/Text';

/** A food with how much of it, on the keypad, and a remove button: a recipe's ingredient, a saved meal's or a stack's item. */
export function FoodAmountRow({ name, glyph, detail, onCommit, onRemove, ...cell }: { name: string; /** What kind of food it is. */ glyph: GlyphSlot; detail?: string; onCommit: (si: number) => void; onRemove: () => void } & Pick<ComponentProps<typeof NumberCell>, 'si' | 'unit' | 'fraction' | 'group'>) {
  const t = useTheme();
  return (
    <GroupRow control>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm, marginRight: -t.space.sm }}>
        <Glyph name={glyph} size={t.type.mark} color={t.colors.accent} />
        <View style={{ flex: 1, gap: t.space.xxs, paddingVertical: t.space.sm }}>
          <Body numberOfLines={2}>{name}</Body>
          {detail ? <Label>{detail}</Label> : null}
        </View>
        <ValueCell wide>
          {/* In a row, as a set's cells stand, so it keeps its own height beside a name of two lines. */}
          <View style={{ flexDirection: 'row' }}>
            <NumberCell {...cell} locked={false} label={`${name} amount`} onCommit={(si) => si != null && si > 0 && onCommit(si)} />
          </View>
        </ValueCell>
        <IconButton glyph="trash" accessibilityLabel={`Remove ${name}`} onPress={onRemove} />
      </View>
    </GroupRow>
  );
}
