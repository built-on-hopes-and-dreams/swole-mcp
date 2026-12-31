import { useState } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import type { DateKey } from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { Columns } from '../../ui/Columns';
import { Body, Label } from '../../ui/Text';
import { monthGrid, type MonthKey } from './month';
import { dayDate } from '../../lib/dates';

const WEEKDAY_INITIALS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** What a day looks like. A day left out is a plain number. */
export interface DayLook {
  /** What stands above the number: a green tick in a ring (a workout done), an empty ring (one planned), a cross (one missed), or a dot (something is there). */
  mark?: 'done' | 'planned' | 'missed' | 'dot';
  /** Nothing to press. */
  off?: boolean;
  /** What it says besides the date, for a screen reader. */
  says?: string;
}

/**
 * A month's weeks of days under their weekday letters: the one calendar of the app, for training, a routine, and picking a day. Today's number
 * stands on the accent, the day chosen on a soft field, and at most one mark above each number, in a place every day keeps free, so
 * the numbers of a week stand on one line.
 */
export function MonthDays({ month, six, today, selected, onSelect, lookOf }: { month: MonthKey; /** Always as tall as the longest month (a picker). */ six?: boolean; today: DateKey; selected: DateKey | null; onSelect: (d: DateKey) => void; lookOf: (d: DateKey) => DayLook | undefined }) {
  const t = useTheme();
  const { width: screen, fontScale } = useWindowDimensions();
  // From the width the month is given; until it is laid out, from a card's on this phone.
  const [width, setWidth] = useState(screen - 4 * t.space.md);
  // A number's place grows with the phone's text as far as its column goes.
  const place = Math.min(width / 7 - t.space.xs, NUMBER * Math.max(1, fontScale));
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ paddingBottom: t.space.xs }}>
        <Columns of={7}>
          {WEEKDAY_INITIALS.map((d, i) => (
            <Label key={i} style={{ textAlign: 'center' }}>{d}</Label>
          ))}
        </Columns>
      </View>
      <Columns of={7}>
        {monthGrid(month, six).map(({ day, inMonth }) => (
          <DayCell key={day} day={day} inMonth={inMonth} today={day === today} selected={day === selected} look={lookOf(day) ?? PLAIN} place={place} onPress={() => onSelect(day)} />
        ))}
      </Columns>
    </View>
  );
}
const PLAIN: DayLook = {};
/** A number's place at the phone's usual text size: a circle, so today's is round. */
const NUMBER = 24;
const NUMBER_LINE = 18;

function DayCell({ day, inMonth, today, selected, look: { mark, off, says }, place, onPress }: { day: DateKey; inMonth: boolean; today: boolean; selected: boolean; look: DayLook; place: number; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled: !!off }}
      accessibilityLabel={[`${today ? 'Today, ' : ''}${dayDate(day)}`, says].filter(Boolean).join(', ')}
      disabled={off}
      onPress={onPress}
      style={{ paddingHorizontal: t.space.xxs, paddingBottom: t.space.xs }}
    >
      {({ pressed }) => (
        // The mark stands on its number and clear of the one over it.
        <View style={{ alignItems: 'center', paddingVertical: t.space.xs, opacity: inMonth ? 1 : t.effects.faded }}>
          {selected || pressed ? <View style={[StyleSheet.absoluteFill, { borderRadius: t.radius.md, backgroundColor: selected ? t.colors.accentSoft : t.colors.raised }]} /> : null}
          <View style={{ height: t.size.dayMark, marginBottom: t.space.xxs, justifyContent: 'center' }}>{mark ? <Mark is={mark} /> : null}</View>
          <View style={{ width: place, height: place, borderRadius: t.radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: today ? t.colors.accent : 'transparent' }}>
            <Body numberOfLines={1} weight={today ? '700' : '500'} maxFontSizeMultiplier={Math.max(1, place / NUMBER)} style={{ color: today ? t.colors.onAccent : off ? t.colors.inkMuted : t.colors.ink, lineHeight: NUMBER_LINE }}>
              {String(Number(day.slice(8)))}
            </Body>
          </View>
        </View>
      )}
    </Pressable>
  );
}

function Mark({ is }: { is: NonNullable<DayLook['mark']> }) {
  const t = useTheme();
  const size = t.size.dayMark;
  if (is === 'missed') return <Glyph name="close" size={size} color={t.colors.danger} />;
  if (is === 'dot') return <View style={{ width: t.size.calendarDot, height: t.size.calendarDot, borderRadius: t.radius.pill, backgroundColor: t.colors.accent }} />;
  const done = is === 'done';
  return (
    <View style={{ width: size, height: size, borderRadius: t.radius.pill, borderWidth: done ? t.effects.stroke : t.effects.hairline, borderColor: done ? t.colors.done : t.colors.inkMuted, alignItems: 'center', justifyContent: 'center' }}>
      {done ? <Glyph name="check" size={size * 0.65} color={t.colors.done} /> : null}
    </View>
  );
}
