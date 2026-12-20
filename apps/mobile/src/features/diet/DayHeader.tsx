import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { addDays } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { useLocal } from '../../data/hooks';
import { useTheme } from '../../theme/ThemeProvider';
import { IconButton } from '../../ui/IconButton';
import { SheetTitle } from '../../ui/SheetTitle';
import { Body, Display, Label } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { useDialog } from '../../ui/dialog/DialogHost';
import { useUserScope } from '../../user/UserScope';
import { addMonths, monthGrid, monthOf, monthTitle } from '../calendar/month';
import { dayTitle, pickDay, today } from './days';

const WEEKDAY_INITIALS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/**
 * The day the Lifestyle screens show (X-2): arrows a day back and forward (never past today: nothing
 * is logged ahead), Today, and the day's name opening a calendar. Nothing here scrolls sideways:
 * sideways swipes belong to the tab pager (lifestyle 2.10).
 */
export function DayHeader({ day }: { day: string }) {
  const t = useTheme();
  const dialog = useDialog();
  const { engine } = useUserScope();
  const now = today();
  const isToday = day >= now;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
      <IconButton glyph="arrow.back" accessibilityLabel="Day before" onPress={() => pickDay(addDays(day, -1))} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${dayTitle(day)}. Pick a day`}
        onPress={() => dialog.sheet((close) => <CalendarSheet engine={engine} day={day} onPick={(d) => close(() => pickDay(d))} />)}
        style={{ flex: 1, alignItems: 'center' }}
        hitSlop={8}
      >
        <Body weight="700">{dayTitle(day)}</Body>
      </Pressable>
      <IconButton glyph="arrow.forward" accessibilityLabel="Day after" disabled={isToday} onPress={() => pickDay(addDays(day, 1))} />
      {isToday ? null : <TextButton label="Today" onPress={() => pickDay(now)} />}
    </View>
  );
}

/**
 * A month of days to jump to; days with food logged carry a dot. Days after today can't be picked.
 * Sheets render at the app root, outside the user scope: the engine comes in as a prop.
 */
export function CalendarSheet({ engine, day, onPick, title = 'Pick a day' }: { engine: Engine; day: string; onPick: (day: string) => void; title?: string }) {
  const t = useTheme();
  const [month, setMonth] = useState(monthOf(day));
  const now = today();
  const grid = monthGrid(month);
  const from = grid[0]!.day;
  const to = grid[grid.length - 1]!.day;
  const logged = useLocal(
    engine,
    ['food_entries'],
    () => new Set(engine.sql.getAllSync<{ day: string }>('SELECT DISTINCT day FROM main.food_entries WHERE owner_id = ? AND day BETWEEN ? AND ?', engine.owner, from, to).map((r) => r.day)),
    [from, to],
  );
  const cell = `${100 / 7}%` as const;
  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle glyph="calendar" kicker="Lifestyle" title={title} />
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <IconButton glyph="arrow.back" accessibilityLabel="Month before" onPress={() => setMonth(addMonths(month, -1))} />
        <Display size={18} style={{ flex: 1, textAlign: 'center' }}>
          {monthTitle(month, now.slice(0, 4))}
        </Display>
        <IconButton glyph="arrow.forward" accessibilityLabel="Month after" disabled={month >= monthOf(now)} onPress={() => setMonth(addMonths(month, 1))} />
      </View>
      <View style={{ flexDirection: 'row' }}>
        {WEEKDAY_INITIALS.map((d, i) => (
          <Label key={i} style={{ width: cell, textAlign: 'center' }}>
            {d}
          </Label>
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {grid.map((g) => {
          const future = g.day > now;
          const picked = g.day === day;
          return (
            <Pressable
              key={g.day}
              disabled={future}
              onPress={() => onPick(g.day)}
              accessibilityRole="button"
              accessibilityState={{ selected: picked, disabled: future }}
              accessibilityLabel={`${dayTitle(g.day)}${logged.has(g.day) ? ', food logged' : ''}`}
              style={{ width: cell, aspectRatio: 1, alignItems: 'center', justifyContent: 'center', borderRadius: t.radius.sm, backgroundColor: picked ? t.colors.accentSoft : 'transparent', opacity: g.inMonth ? 1 : 0.4 }}
            >
              <Body tone={future ? 'muted' : 'ink'} weight={g.day === now ? '700' : '400'}>
                {String(Number(g.day.slice(8)))}
              </Body>
              <View style={{ width: 4, height: 4, borderRadius: t.radius.pill, marginTop: 2, backgroundColor: logged.has(g.day) ? t.colors.accent : 'transparent' }} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
