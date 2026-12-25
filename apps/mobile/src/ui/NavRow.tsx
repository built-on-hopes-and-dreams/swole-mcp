import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { FormGroup, RowLine, usePlace } from './FormGroup';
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
  onPress,
  tone = 'ink',
  accessory,
  accessoryLabel,
}: {
  title: string;
  detail?: string;
  glyph?: GlyphSlot;
  onPress: () => void;
  tone?: 'ink' | 'danger';
  /** A small mark before the arrow, such as a medal. */
  accessory?: ReactNode;
  /** What the mark says to a screen reader ("2 records, best gold"). */
  accessoryLabel?: string;
}) {
  const t = useTheme();
  const grouped = usePlace() === 'group';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, detail, accessoryLabel].filter(Boolean).join(', ')}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: t.space.md,
        minHeight: grouped ? 52 : 48,
        paddingVertical: t.space.sm,
        paddingHorizontal: grouped ? t.space.md : 0,
        backgroundColor: pressed ? t.colors.raised : 'transparent',
      })}
    >
      {grouped ? <RowLine /> : null}
      {glyph ? <Glyph name={glyph} size={20} color={tone === 'danger' ? t.colors.danger : t.colors.accent} /> : null}
      <View style={{ flex: 1, gap: t.space.xxs }}>
        <Body weight={grouped ? '500' : '700'} tone={tone === 'danger' && !detail ? 'danger' : 'ink'}>{title}</Body>
        {detail ? <Label tone={tone === 'danger' ? 'danger' : 'muted'}>{detail}</Label> : null}
      </View>
      {accessory}
      {tone === 'ink' ? <Glyph name="chevron.forward" size={16} color={t.colors.inkMuted} /> : null}
    </Pressable>
  );
}
