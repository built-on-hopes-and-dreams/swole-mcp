import { View } from 'react-native';
import type { Engine } from '../../data/engine';
import { useLocal } from '../../data/hooks';
import { useTheme } from '../../theme/ThemeProvider';
import { SheetTitle } from '../../ui/SheetTitle';
import { DayGrid } from '../calendar/DayGrid';
import { today } from './days';

/**
 * A month of days to jump to; days with food logged carry a dot. Days after today can't be picked.
 * Sheets render at the app root, outside the user scope: the engine comes in as a prop.
 */
export function CalendarSheet({ engine, day, onPick, title = 'Pick a day' }: { engine: Engine; day: string; onPick: (day: string) => void; title?: string }) {
  const t = useTheme();
  const now = today();
  const useLogged = (from: string, to: string) =>
    useLocal(
      engine,
      ['food_entries'],
      () => new Set(engine.sql.getAllSync<{ day: string }>('SELECT DISTINCT day FROM main.food_entries WHERE owner_id = ? AND day BETWEEN ? AND ?', engine.owner, from, to).map((r) => r.day)),
      [from, to],
    );
  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle glyph="calendar" kicker="Lifestyle" title={title} />
      <DayGrid day={day} today={now} max={now} onPick={onPick} useMarked={useLogged} markLabel="food logged" />
    </View>
  );
}
