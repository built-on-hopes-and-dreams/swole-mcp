import { memo, useState } from 'react';
import { View } from 'react-native';
import { dayNumber, keyOfDay, type CommandOutput, type ResolvedUnits } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { Card } from '../../ui/Card';
import { useCardWidth } from '../../ui/page';
import { SectionTitle } from '../../ui/SectionTitle';
import { TimeChart } from '../../ui/TimeChart';
import { Body, Figure, Label } from '../../ui/Text';
import { weightText } from '../body/format';
import { dayTitle } from '../diet/days';
import { inRange, liftText, movedLift, onDays, relativeText, type LiftView } from './lifts';

/**
 * A lift over the range (B-5): its estimated 1-rep max per session (tap for one day's), then, unless numbers are
 * hidden, the same against body weight and the weight trend on the same days.
 */
export const LiftOverTime = memo(function LiftOverTime({ lift: l, trend, from, to, units, hide }: { lift: LiftView; trend: CommandOutput<'list_body'>['trend']; from: string; to: string; units: ResolvedUnits; hide: boolean }) {
  const t = useTheme();
  const width = useCardWidth();
  const [picked, setPicked] = useState<number | null>(null);
  const span = { from: dayNumber(from), to: dayNumber(to) };
  const pts = inRange(l.points, from, to);
  const rel = inRange(l.relative, from, to);
  const last = pts[pts.length - 1];
  const lastRel = rel[rel.length - 1];
  const hit = onDays(pts).find((p) => p.x === picked);
  if (!last) return <Body tone="muted">Not trained in these weeks</Body>;
  const moved = movedLift(l, pts, units);
  return (
    <View style={{ gap: t.space.lg }}>
      <Card gap="md">
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: t.space.sm }}>
          <View>
            <Label>{hit ? dayTitle(keyOfDay(hit.x)) : 'Estimated 1-rep max'}</Label>
            <Figure size={t.type.cardValue}>{liftText(l, hit ? hit.y : last.value, units)}</Figure>
          </View>
          {moved ? <Label>{moved === 'No change' ? moved : `${moved} in these weeks`}</Label> : null}
        </View>
        <TimeChart
          width={width}
          {...span}
          dots={onDays(pts)}
          line={onDays(pts)}
          selected={picked}
          onSelect={setPicked}
          format={(kg) => liftText(l, kg, units)}
          summary={`${l.name}: estimated 1-rep max over ${pts.length} ${pts.length === 1 ? 'session' : 'sessions'}, latest ${liftText(l, last.value, units)}`}
        />
      </Card>
      {hide || !lastRel ? null : (
        <View style={{ gap: t.space.md }}>
          <SectionTitle title="Against your body weight" />
          <Card gap="md">
            <Body weight="700">{relativeText(lastRel.value)}</Body>
            {rel.length > 1 ? (
              <TimeChart width={width} height={t.size.chartSmall} {...span} dots={onDays(rel)} line={onDays(rel)} format={(r) => `${r.toFixed(2)}×`} summary={`${l.name} against body weight over ${rel.length} sessions, latest ${relativeText(lastRel.value)}`} />
            ) : null}
            {trend.length ? (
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
