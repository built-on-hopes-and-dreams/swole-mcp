import { View, useWindowDimensions } from 'react-native';
import { addDays, mondayOf, routineProgress, type DateKey, type Routine, type RoutineOverview } from '@swole/shared';
import { shortDate } from '../../lib/dates';
import { useTheme } from '../../theme/ThemeProvider';
import { Card } from '../../ui/Card';
import { FIXED_TEXT_MAX } from '../../ui/cellSize';
import { Rail } from '../../ui/Rail';
import { RollingFigure } from '../../ui/RollingFigure';
import { Label } from '../../ui/Text';

/**
 * How far a routine is (ADR 0110): "12 of 48" in the middle, a rail across the whole card under it, and a fact at either end. One with an
 * end counts all of itself; an open one, which has no "of", counts its week, a part of the rail for each of the week's workouts.
 */
export function ProgressCard({ routine, overview, today }: { routine: Routine; overview: RoutineOverview; today: DateKey }) {
  const t = useTheme();
  const { fontScale } = useWindowDimensions();
  const p = routineProgress(routine, overview, today);
  // Ended before its first day: nothing was ever planned.
  if (!p.of) return null;
  const day = (key: DateKey) => shortDate(key, new Date(`${today}T12:00:00`));
  const now = mondayOf(today);
  const title = p.span === 'whole' ? 'Workouts' : p.week === now ? 'This week' : p.week === addDays(now, 7) ? 'Next week' : `Week of ${day(p.week!)}`;
  const count = `${p.done} of ${p.of}`;
  const began = `${routine.startDate > today ? 'Starts' : 'Started'} ${day(routine.startDate)}`;
  const total = p.ends ? `${p.ends < today || routine.endedAt ? 'Ended' : 'Ends'} ${day(p.ends)}` : `${p.total} in total`;
  const missed = p.missed ? `${p.missed} missed` : null;
  const live = p.marks.findIndex((m) => m === 'due' || m === 'upcoming');
  return (
    <Card gap="md" aura>
      <View accessible accessibilityRole="progressbar" accessibilityLabel={`${title}, ${count} done`} accessibilityValue={{ min: 0, max: p.of, now: p.done }} style={{ gap: t.space.md }}>
        <View style={{ alignItems: 'center', gap: t.space.xs }}>
          <Label>{title}</Label>
          <RollingFigure text={count} size={t.type.hero * Math.min(fontScale, FIXED_TEXT_MAX)} />
        </View>
        <Rail parts={p.span === 'week' ? p.marks.map((m, i) => ({ key: String(i), fill: m === 'done' ? 1 : 0, live: i === live })) : [{ key: 'all', fill: p.done / p.of, live: p.done < p.of }]} />
      </View>
      <View style={{ flexDirection: 'row', gap: t.space.sm }}>
        <Label style={{ flex: 1 }}>{began}</Label>
        {missed ? <Label style={{ textAlign: 'center' }}>{missed}</Label> : null}
        <Label style={{ flex: 1, textAlign: 'right' }}>{total}</Label>
      </View>
    </Card>
  );
}
