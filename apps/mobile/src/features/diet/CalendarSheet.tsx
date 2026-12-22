import { useState } from 'react';
import { Pressable, View } from 'react-native';
import type { Engine } from '../../data/engine';
import { useLocal } from '../../data/hooks';
import { useTheme } from '../../theme/ThemeProvider';
import { IconButton } from '../../ui/IconButton';
import { SheetTitle } from '../../ui/SheetTitle';
import { Body, Display, Label } from '../../ui/Text';
import { addMonths, monthGrid, monthOf, monthTitle } from '../calendar/month';
import { dayTitle, today } from './days';

const WEEKDAY_INITIALS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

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
        <Display size={t.type.heading} style={{ flex: 1, textAlign: 'center' }}>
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
              style={{ width: cell, aspectRatio: 1, alignItems: 'center', justifyContent: 'center', borderRadius: t.radius.sm, backgroundColor: picked ? t.colors.accentSoft : 'transparent', opacity: g.inMonth ? 1 : t.effects.faded }}
            >
              <Body tone={future ? 'muted' : 'ink'} weight={g.day === now ? '700' : '400'}>
                {String(Number(g.day.slice(8)))}
              </Body>
              <View style={{ width: t.size.calendarDot, height: t.size.calendarDot, borderRadius: t.radius.pill, marginTop: t.space.xxs, backgroundColor: logged.has(g.day) ? t.colors.accent : 'transparent' }} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
