import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { FormGroup, RowLine, usePlace } from './FormGroup';
import { CHIP_H } from './Chip';
import { rowHeight, textPad, tuckEnd } from './nest';
import { Badge } from './Badge';
import { Body, Label } from './Text';

/** A list of NavRows or ToggleRows, as one group (settings-style menu). */
export function NavList({ children }: { children: ReactNode }) {
  return <FormGroup>{children}</FormGroup>;
}

/**
 * One compact tappable row: an icon where the row is an action or a place, its title, and an arrow. `detail`
 * is for what tells the user's own things apart (a date, a plan's exercises), never for what the row does.
 * Navigates on press, never awaits.
 */
export function NavRow({
  title,
  detail,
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
}: {
  title: string;
  detail?: string;
  glyph?: GlyphSlot;
  /** What kind of thing of theirs it is (a workout, a routine, a template): its icon on a soft disc, so lists read at a glance. */
  badge?: GlyphSlot;
  onPress?: () => void;
  /** `accent`: something the row does here (add one); `danger`: takes something away. Neither goes anywhere, so no arrow. */
  tone?: 'ink' | 'accent' | 'danger';
  /** A small mark before the arrow, such as a medal. */
  accessory?: ReactNode;
  /** What the mark says to a screen reader ("2 records, best gold"). */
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
  const [pressed, setPressed] = useState(false);
  const inside = {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: t.space.md,
    minHeight: grouped ? rowHeight(t) : 48,
    paddingVertical: grouped ? textPad(t) : t.space.sm,
  } as const;
  const says = [title, value, valueDetail, detail, accessoryLabel].filter(Boolean).join(', ');
  const body = (
    <>
      {badge ? <Badge glyph={badge} tone={tone === 'danger' ? 'danger' : 'accent'} /> : null}
      {glyph ? <Glyph name={glyph} size={20} color={tone === 'danger' ? t.colors.danger : t.colors.accent} /> : null}
      <View style={{ flex: 1, gap: t.space.xxs }}>
        <Body weight={grouped ? '500' : '700'} tone={tone === 'danger' && detail ? 'ink' : tone}>{title}</Body>
        {detail ? <Label tone={tone === 'danger' ? 'danger' : 'muted'}>{detail}</Label> : null}
      </View>
      {value !== undefined ? (
        <View style={{ flexShrink: 1, maxWidth: '60%', alignItems: 'flex-end', gap: t.space.xxs }}>
          <Body tone={onPress ? 'ink' : 'muted'} style={{ textAlign: 'right' }}>{value}</Body>
          {valueDetail ? <Label>{valueDetail}</Label> : null}
        </View>
      ) : null}
      {accessory}
      {end === undefined && value === undefined && tone === 'ink' && onPress ? <Glyph name="chevron.forward" size={16} color={t.colors.inkMuted} /> : null}
    </>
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
