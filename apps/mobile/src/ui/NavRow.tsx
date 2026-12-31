import { useState, type ReactNode } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { FormGroup, RowLine, usePlace } from './FormGroup';
import { CHIP_H } from './Chip';
import { rowHeight, textPad, tuckEnd } from './nest';
import { Badge } from './Badge';
import { Columns } from './Columns';
import { Body, Label } from './Text';

/** A list of NavRows or ToggleRows, as one group (settings-style menu). */
export function NavList({ children }: { children: ReactNode }) {
  return <FormGroup>{children}</FormGroup>;
}

/**
 * What a row wears, decided at every place that draws one (ADR 0103): leaving it out doesn't compile. `badge`: a thing of
 * theirs (a workout, a routine, an exercise, a food, a record), its icon on a soft disc, so lists read at a glance. `glyph`: a place or an
 * action. `plain`: neither, and which of the two it is: a `reading` beside its name, or a `choice` in a sheet. A row that does something here
 * (`accent`, `danger`) says so in its color and may have an icon.
 */
type Kind =
  | { badge: GlyphSlot; glyph?: undefined; plain?: undefined; tone?: 'ink' | 'accent' | 'danger' }
  | { glyph: GlyphSlot; badge?: undefined; plain?: undefined; tone?: 'ink' | 'accent' | 'danger' }
  | { plain: 'reading' | 'choice'; badge?: undefined; glyph?: undefined; tone?: 'ink' | 'accent' | 'danger' }
  | { tone: 'accent' | 'danger'; badge?: undefined; glyph?: undefined; plain?: undefined };

/**
 * One compact tappable row: its icon, its title, and an arrow. `detail`
 * is for what tells the user's own things apart (a date, a plan's exercises), never for what the row does.
 * Navigates on press, never awaits.
 */
export function NavRow({
  title,
  detail,
  facts,
  below,
  glyph,
  badge,
  onPress,
  tone = 'ink',
  accessory,
  accessoryLabel,
  value,
  valueDetail,
  end,
  endFilled,
  onLongPress,
  hint,
  menuLabel,
}: Kind & {
  title: string;
  detail?: string;
  /** Several figures of the thing, each with its name, two to a line: to be read one by one, not as a sentence. */
  facts?: readonly { label: string; value: string }[];
  /** A line under its words: figures and marks that beside them would leave the name no room. `accessoryLabel` says it. */
  below?: ReactNode;
  /** `tone`: `accent` for something the row does here (add one), `danger` for one that takes something away. Neither goes anywhere, so no arrow. */
  onPress?: () => void;
  /** A small mark before the arrow, such as a medal. */
  accessory?: ReactNode;
  /** What the mark, and the line `below`, say to a screen reader ("2 records, best gold"). */
  accessoryLabel?: string;
  /** What the row holds, at its end (a date, an amount), in place of the arrow. */
  value?: string;
  /** A second line under it. */
  valueDetail?: string;
  /** The row's own control in place of the arrow (a remove button); null for a row that goes nowhere. */
  end?: ReactNode;
  /** That control has a shape of its own (a chip), not a bare mark: it stands in from the edge as a control does. */
  endFilled?: boolean;
  onLongPress?: () => void;
  /** What a hold does, for a screen reader. */
  hint?: string;
  /** The hold as an action of its own for a screen reader. */
  menuLabel?: string;
}) {
  const t = useTheme();
  const grouped = usePlace() === 'group';
  // Beside large text a mark would leave the words a column a word wide.
  const under = useWindowDimensions().fontScale >= 1.4;
  const [pressed, setPressed] = useState(false);
  const inside = {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.space.md,
    minHeight: grouped ? rowHeight(t) : 48,
    paddingVertical: grouped ? textPad(t) : t.space.sm,
  } as const;
  const says = [title, value, valueDetail, detail, ...(facts ?? []).map((f) => `${f.label} ${f.value}`), accessoryLabel].filter(Boolean).join(', ');
  const line = (
    <>
      {badge ? <Badge glyph={badge} tone={tone === 'danger' ? 'danger' : 'accent'} /> : null}
      {glyph ? <Glyph name={glyph} size={20} color={tone === 'danger' ? t.colors.danger : t.colors.accent} /> : null}
      <View style={{ flex: 1, gap: t.space.xxs }}>
        <Body weight={grouped ? '500' : '700'} tone={tone === 'danger' && detail ? 'ink' : tone}>{title}</Body>
        {detail ? <Label tone={tone === 'danger' ? 'danger' : 'muted'}>{detail}</Label> : null}
        {below || (accessory && under) ? <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: t.space.sm }}>{below}{under ? accessory : null}</View> : null}
      </View>
      {value !== undefined ? (
        <View style={{ flexShrink: 1, maxWidth: '60%', alignItems: 'flex-end', gap: t.space.xxs }}>
          <Body tone={onPress ? 'ink' : 'muted'} style={{ textAlign: 'right' }}>{value}</Body>
          {valueDetail ? <Label>{valueDetail}</Label> : null}
        </View>
      ) : null}
      {under ? null : accessory}
      {end === undefined && value === undefined && tone === 'ink' && onPress ? <Glyph name="chevron.forward" size={16} color={t.colors.inkMuted} /> : null}
    </>
  );
  // Its figures take the whole width under its name, not what the icon and the marks leave.
  const body = facts?.length ? (
    <View style={{ flex: 1, gap: t.space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md }}>{line}</View>
      <Columns of={2} gap={t.space.sm}>
        {facts.map((f) => (
          <View key={f.label}>
            <Label>{f.label}</Label>
            <Body weight="700">{f.value}</Body>
          </View>
        ))}
      </Columns>
    </View>
  ) : (
    line
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm, paddingHorizontal: grouped ? t.space.md : 0, backgroundColor: pressed ? t.colors.raised : 'transparent' }}>
      {grouped ? <RowLine /> : null}
      {onPress ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={says}
          accessibilityHint={hint}
          onPress={onPress}
          onLongPress={onLongPress}
          onPressIn={() => setPressed(true)}
          onPressOut={() => setPressed(false)}
          accessibilityActions={menuLabel ? [{ name: 'menu', label: menuLabel }] : undefined}
          onAccessibilityAction={menuLabel ? onLongPress : undefined}
          style={inside}
        >
          {body}
        </Pressable>
      ) : (
        <View accessible accessibilityLabel={says} style={inside}>
          {body}
        </View>
      )}
      {/* A control of its own, beside what the row does, so a screen reader reaches both. Its mark, not its touch area, ends where the row's text would. */}
      {end ? <View style={{ marginRight: grouped ? (endFilled ? tuckEnd(t, CHIP_H) : -t.space.sm) : 0 }}>{end}</View> : null}
    </View>
  );
}
