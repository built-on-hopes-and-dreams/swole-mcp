import { useState, type ReactNode } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { contrastRatio, mixColor, type DateKey } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { Body, Label } from '../../ui/Text';
import { monthGrid, type MonthKey } from './month';
import { dayDate } from '../../lib/dates';

const WEEKDAY_INITIALS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const CELL = `${100 / 7}%` as const;

/** What a day looks like. A day left out is a plain number. */
export interface DayLook {
  /** Filled with the accent, from 0 (not) to 1 (all of it): something was done. */
  fill?: number;
  /** A dashed outline: something is planned. */
  ring?: boolean;
  /** Something planned did not happen. */
  missed?: boolean;
  /** Nothing to press. */
  off?: boolean;
  /** Under the number, drawn in the colour the number has. `room`: how wide the inside of a day is. */
  marks?: (color: string, room: number) => ReactNode;
  /** What it says besides the date, for a screen reader. */
  says?: string;
}

/** Six weeks of days under their weekday letters: the one calendar of the app, for training, a routine, and picking a day. */
export function MonthDays({ month, today, selected, onSelect, lookOf }: { month: MonthKey; today: DateKey; selected: DateKey | null; onSelect: (d: DateKey) => void; lookOf: (d: DateKey) => DayLook | undefined }) {
  const t = useTheme();
  // A day's inside, from the width the month is given; until it is laid out, from a card's on this phone.
  const [width, setWidth] = useState(useWindowDimensions().width - 4 * t.space.md);
  const room = width / 7 - t.space.xs - 2 * t.effects.stroke;
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <View style={{ flexDirection: 'row' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {WEEKDAY_INITIALS.map((d, i) => (
          <Label key={i} style={{ width: CELL, textAlign: 'center' }}>
            {d}
          </Label>
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {monthGrid(month).map(({ day, inMonth }) => (
          <DayCell key={day} day={day} inMonth={inMonth} today={day === today} selected={day === selected} look={lookOf(day) ?? PLAIN} room={room} onPress={() => onSelect(day)} />
        ))}
      </View>
    </View>
  );
}
const PLAIN: DayLook = {};
const NUMBER_LINE = 18;

function DayCell({ day, inMonth, today, selected, look: { fill = 0, ring, missed, off, marks, says }, room, onPress }: { day: DateKey; inMonth: boolean; today: boolean; selected: boolean; look: DayLook; room: number; onPress: () => void }) {
  const t = useTheme();
  // The number follows the phone's text size as far as a mark still fits under it.
  const textMax = Math.max(1, (room - t.size.dayMark) / NUMBER_LINE);
  // The fill runs from the surface to the full accent; its text takes whichever ink reads better on it.
  const on = fill > 0 ? mixColor(t.colors.surface, t.colors.accent, fill) : 'transparent';
  const plain = missed ? t.colors.danger : today ? t.colors.accent : off ? t.colors.inkMuted : t.colors.ink;
  const ink = fill === 0 ? plain : contrastRatio(t.colors.onAccent, on) > contrastRatio(t.colors.ink, on) ? t.colors.onAccent : t.colors.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled: !!off }}
      accessibilityLabel={[`${today ? 'Today, ' : ''}${dayDate(day)}`, says].filter(Boolean).join(', ')}
      disabled={off}
      onPress={onPress}
      // A seventh of the row, as tall as it is wide.
      style={{ width: CELL, aspectRatio: 1, padding: t.space.xs / 2 }}
    >
      {({ pressed }) => (
        <View
          style={{
            flex: 1,
            borderRadius: t.radius.sm,
            backgroundColor: pressed && fill === 0 ? t.colors.raised : on,
            borderWidth: t.effects.stroke,
            borderStyle: ring && !selected ? 'dashed' : 'solid',
            borderColor: selected ? t.colors.ink : ring ? t.colors.accent : 'transparent',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: inMonth ? 1 : t.effects.faded,
          }}
        >
          <Body weight={today || fill > 0 || ring ? '700' : '400'} maxFontSizeMultiplier={textMax} style={{ color: ink, lineHeight: NUMBER_LINE }}>
            {String(Number(day.slice(8)))}
          </Body>
          {marks?.(ink, room)}
        </View>
      )}
    </Pressable>
  );
}

/** What the looks mean, on one line or more under the month. */
export function MonthKeyRow({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: t.space.md, rowGap: t.space.xs, marginTop: t.space.sm }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {children}
    </View>
  );
}

/** One of them: a small day as it looks, or a mark, and its name. */
export function KeyItem({ look, mark, label }: { look?: Pick<DayLook, 'fill' | 'ring'>; mark?: ReactNode; label: string }) {
  const t = useTheme();
  const s = t.type.caption;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
      {mark ?? (
        <View style={{ width: s, height: s, borderRadius: t.radius.sm / 2, borderWidth: t.effects.stroke, borderStyle: look?.ring ? 'dashed' : 'solid', borderColor: look?.ring ? t.colors.accent : 'transparent', backgroundColor: look?.fill ? t.colors.accent : 'transparent' }} />
      )}
      <Label>{label}</Label>
    </View>
  );
}
