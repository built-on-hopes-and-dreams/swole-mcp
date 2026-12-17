import type { ReactNode } from 'react';
import { View } from 'react-native';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { Display, Kicker } from './Text';

/**
 * The top of every sheet (ADR 0040): a kicker line (a glyph and what the sheet is about, in the
 * accent) over the title, with an optional mark before the title and something at its right
 * (a value, a mark). One look for set options, a set's performance, timers and ending a workout.
 */
export function SheetTitle({
  kicker,
  glyph,
  title,
  lead,
  aside,
}: {
  kicker: string;
  glyph?: GlyphSlot;
  title?: string;
  /** Before the title (a set's type mark). */
  lead?: ReactNode;
  /** At the title's right (a running time). */
  aside?: ReactNode;
}) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
        {glyph ? <Glyph name={glyph} size={t.type.kickerGlyph} color={t.colors.accent} /> : null}
        <Kicker style={{ flex: 1 }} numberOfLines={1}>
          {kicker}
        </Kicker>
      </View>
      {title != null || aside != null ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
          {lead}
          <Display size={24} style={{ flex: 1 }} numberOfLines={2}>
            {title}
          </Display>
          {aside}
        </View>
      ) : null}
    </View>
  );
}
