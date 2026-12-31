/**
 * What the Progress tab shows of your training over weeks (ADR 0093): the workouts' own figures week by week, how
 * strong the lifts you follow are, and where the work went. Each figure is the recap's own (WORKOUT_STATS,
 * recordAchievements, muscleStimulus, the performance series) summed by the shared progress functions; nothing here
 * computes one. Props in, so render tests draw them.
 */
import { memo, useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import type { FocusGroup, ResolvedUnits, TrainingWeek, Week } from '@swole/shared';
import { formatLength } from '../../lib/elapsed';
import { useTheme } from '../../theme/ThemeProvider';
import { Card } from '../../ui/Card';
import { NavList, NavRow } from '../../ui/NavRow';
import { SectionTitle } from '../../ui/SectionTitle';
import { Sparkline } from '../../ui/Sparkline';
import { TargetBar } from '../../ui/TargetBar';
import { TextButton } from '../../ui/TextButton';
import { Body, Label } from '../../ui/Text';
import { WeeksCard } from '../trends/WeeksCard';
import { formatStat } from '../workout/format';
import { liftText, movedLift, relativeText, weekBests, type LiftView } from './lifts';

const count = (n: number) => String(Math.round(n));

/** Workouts, sets, volume and time over the range, one of them drawn by week. */
export const TrainingWeeks = memo(function TrainingWeeks({ weeks, units }: { weeks: readonly TrainingWeek[]; units: ResolvedUnits }) {
  const sum = (f: (w: TrainingWeek) => number) => weeks.reduce((a, w) => a + f(w), 0);
  if (!sum((w) => w.sessions)) return <Body tone="muted">No workouts in these weeks</Body>;
  const prs = sum((w) => w.prs);
  const metric = (label: string, f: (w: TrainingWeek) => number, format: (v: number) => string) => ({
    label,
    value: format(sum(f)),
    weeks: weeks.map((w) => (w.sessions ? f(w) : null)),
    format,
    none: 'No workouts',
    legend: prs ? `${prs} ${prs === 1 ? 'PR' : 'PRs'} in these weeks` : undefined,
    more: (i: number) => (weeks[i]!.prs ? `${weeks[i]!.prs} ${weeks[i]!.prs === 1 ? 'PR' : 'PRs'}` : null),
  });
  return (
    <WeeksCard
      weeks={weeks}
      metrics={[
        metric('Volume', (w) => w.volumeKg, (kg) => formatStat('load', kg, units)),
        metric('Workouts', (w) => w.sessions, count),
        metric('Sets', (w) => w.sets, count),
        metric('Time', (w) => w.durationMs, formatLength),
      ]}
    />
  );
});

/** The largest text size at which a lift's row has room for its line. */
const LINES_UP_TO = 1.3;

/** Each lift's estimated 1-rep max, the best of its latest week; how far that is from the range's first; and the weeks' line. A row opens the lift. */
export const Strength = memo(function Strength({ lifts, weeks, units, hide, onOpen, onChoose }: { lifts: readonly LiftView[]; weeks: readonly Week[]; units: ResolvedUnits; hide: boolean; onOpen: (id: string) => void; onChoose: () => void }) {
  const t = useTheme();
  // Large text needs the row's width for the lift's name.
  const roomy = useWindowDimensions().fontScale <= LINES_UP_TO;
  // With no lift trained in two of the weeks there is no line to keep room for.
  const lines = roomy && lifts.some((l) => weekBests(l.points, weeks).length > 1);
  return (
    <View style={{ gap: t.space.md }}>
      <SectionTitle title="Strength" about="Your estimated 1-rep max in each lift: the most you could lift once, worked out from your best set of the week." action={<TextButton label="Choose lifts" onPress={onChoose} />} />
      {lifts.length ? (
        <NavList>
          {lifts.map((l) => {
            const pts = weekBests(l.points, weeks);
            const last = pts[pts.length - 1];
            const relative = weekBests(l.relative, weeks).pop();
            return (
              <NavRow
                key={l.id}
                badge={l.glyph}
                title={l.name}
                detail={last ? (relative && !hide ? relativeText(relative.value) : undefined) : 'Not trained in these weeks'}
                accessoryLabel={last ? [liftText(l, last.value, units), movedLift(l, pts, units)].filter(Boolean).join(', ') : undefined}
                below={
                  last ? (
                    <>
                      <Body weight="700">{liftText(l, last.value, units)}</Body>
                      <Label style={{ flex: 1 }}>{movedLift(l, pts, units) ?? ''}</Label>
                      {lines ? <Sparkline values={pts.map((p) => p.value)} width={t.size.rowTrend.width} height={t.size.rowTrend.height} /> : null}
                    </>
                  ) : undefined
                }
                onPress={() => onOpen(l.id)}
              />
            );
          })}
        </NavList>
      ) : (
        <Body tone="muted">Lifts with weight and reps show here.</Body>
      )}
    </View>
  );
});

/** The groups shown before "All". */
const FOCUS_FIRST = 5;

/** Each muscle group's share of the range's work, the most-worked first. */
export const MuscleShares = memo(function MuscleShares({ focus }: { focus: readonly FocusGroup[] }) {
  const t = useTheme();
  const [all, setAll] = useState(false);
  const shown = all ? focus : focus.slice(0, FOCUS_FIRST);
  return (
    <View style={{ gap: t.space.md }}>
      <SectionTitle
        title="Muscles"
        about="Each set’s volume split over its exercise’s muscles, as on the body map: a group’s share of all of it."
        action={focus.length > FOCUS_FIRST ? <TextButton label={all ? 'Show fewer' : `Show all ${focus.length}`} onPress={() => setAll(!all)} /> : undefined}
      />
      <Card>
        {shown.map((g) => (
          <TargetBar key={g.groupId} label={g.label} value={g.share} target={null} most={focus[0]!.share} text={`${Math.round(g.share * 100)}%`} />
        ))}
      </Card>
    </View>
  );
});
