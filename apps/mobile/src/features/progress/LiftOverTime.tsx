import { memo, useState } from 'react';
import { View } from 'react-native';
import { dayNumber, isLine, keyOfDay, type CommandOutput, type ResolvedUnits, type Week } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { Card } from '../../ui/Card';
import { useCardWidth } from '../../ui/page';
import { SectionTitle } from '../../ui/SectionTitle';
import { TimeChart } from '../../ui/TimeChart';
import { Amount } from '../../ui/Amount';
import { Body, Label } from '../../ui/Text';
import { weightText } from '../body/format';
import { dayTitle } from '../diet/days';
import { inRange, liftText, lineOf, liftTrend, movedLift, onDays, relativeText, type LiftView } from './lifts';

/**
 * A lift over the range (B-5): its estimated 1-rep max, a dot for each day it was trained and the line through them, or through each week's best when there are many (tap for one day's), then, unless numbers are
 * hidden, the same against body weight and the weight trend on the same days.
 */
export const LiftOverTime = memo(function LiftOverTime({ lift: l, trend, weeks, units, hide }: { lift: LiftView; trend: CommandOutput<'list_body'>['trend']; weeks: readonly Week[]; units: ResolvedUnits; hide: boolean }) {
  const t = useTheme();
  const width = useCardWidth();
  const [picked, setPicked] = useState<number | null>(null);
  const [from, to] = [weeks[0]!.from, weeks[weeks.length - 1]!.to];
  const { points: bests, relative: shares } = liftTrend(l, weeks);
  const span = { from: dayNumber(from), to: dayNumber(to) };
  const pts = inRange(l.points, from, to);
  const rel = inRange(l.relative, from, to);
  const last = bests[bests.length - 1];
  const lastRel = shares[shares.length - 1];
  const hit = onDays(pts).find((p) => p.x === picked);
  if (!last) return <Body tone="muted">Not trained in these weeks</Body>;
  const line = lineOf(l, weeks);
  const moved = movedLift(l, bests, units, line);
  const dated = line !== null && isLine(line) && line.held;
  return (
    <View style={{ gap: t.space.lg }}>
      <Card gap="md">
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap', justifyContent: 'space-between', gap: t.space.sm }}>
          <View>
            <Label>{hit ? dayTitle(keyOfDay(hit.x)) : 'Estimated 1-rep max'}</Label>
            <Amount value={liftText(l, hit ? hit.y : last.value, units)} />
          </View>
          {moved ? <Label>{moved === 'No change' || dated ? moved : `${moved} in these weeks`}</Label> : null}
        </View>
        <TimeChart
          width={width}
          {...span}
          dots={onDays(pts)}
          line={onDays(inRange(bests, from, to))}
          selected={picked}
          onSelect={setPicked}
          format={(kg) => liftText(l, kg, units)}
          summary={`${l.name}: estimated 1-rep max over ${pts.length} ${pts.length === 1 ? 'day' : 'days'}, now ${liftText(l, last.value, units)}`}
        />
      </Card>
      {hide || !lastRel ? null : (
        <View style={{ gap: t.space.md }}>
          <SectionTitle title="Against your body weight" />
          <Card gap="md">
            <Body weight="700">{relativeText(lastRel.value)}</Body>
            {rel.length > 1 ? (
              <TimeChart width={width} height={t.size.chartSmall} {...span} dots={onDays(rel)} line={onDays(inRange(shares, from, to))} format={(r) => `${r.toFixed(2)}×`} summary={`${l.name} against body weight over ${rel.length} days, latest ${relativeText(lastRel.value)}`} />
            ) : null}
            {trend.length > 1 ? (
              <>
                <Label>Weight trend</Label>
                <TimeChart
                  width={width}
                  height={t.size.chartSmall}
                  {...span}
                  dots={[]}
                  line={trend.map((p) => ({ x: dayNumber(p.day), y: p.trendKg }))}
                  format={(kg) => weightText(units, kg, false)}
                  summary={`Weight trend on the same days, latest ${weightText(units, trend[trend.length - 1]!.trendKg, false)}`}
                />
              </>
            ) : null}
          </Card>
        </View>
      )}
    </View>
  );
});
