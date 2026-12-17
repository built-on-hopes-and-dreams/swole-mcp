import { View } from 'react-native';
import type { Workout } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { StatCell, type Stat } from '../../ui/StatStrip';
import { MuscleSummary } from './MuscleSummary';

/**
 * The running workout at a glance (ADR 0033): one filled band across the screen, edge to edge,
 * closed by hairlines above and below, so it reads apart from the unfilled exercise rows under it.
 * Inside, the totals sit in equal columns (a third of the screen each), parted by hairlines, each
 * column's text one margin (md) in from its edge, so the first column's text is on the screen
 * margin. A hairline across, then the muscle row (folded), its title on the same margin.
 */
export function WorkoutSummary({
  stats,
  workout,
  bodyMassKg,
  ready,
}: {
  stats: readonly Stat[];
  workout: Pick<Workout, 'exercises'>;
  bodyMassKg: number | null;
  /** False until the screen's slide-in ends: the muscle sums wait for it (ADR 0003). */
  ready: boolean;
}) {
  const t = useTheme();
  return (
    <View style={{ backgroundColor: t.colors.surface, borderTopWidth: 1, borderBottomWidth: 1, borderColor: t.colors.line }}>
      <View style={{ flexDirection: 'row' }}>
        {stats.map((s, i) => (
          <StatCell
            key={s.label}
            stat={s}
            style={{ padding: t.space.md, borderLeftWidth: i === 0 ? 0 : 1, borderColor: t.colors.line }}
          />
        ))}
      </View>
      <View style={{ borderTopWidth: 1, borderColor: t.colors.line }}>
        <MuscleSummary workout={workout} bodyMassKg={bodyMassKg} defaultOpen={false} framed={false} ready={ready} />
      </View>
    </View>
  );
}
