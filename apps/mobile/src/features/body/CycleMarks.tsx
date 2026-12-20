import { memo } from 'react';
import { View } from 'react-native';
import { CYCLE_FLOWS } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { useTheme } from '../../theme/ThemeProvider';
import { Chip } from '../../ui/Chip';
import { Kicker, Label } from '../../ui/Text';
import { quiet, undoable } from '../diet/actions';
import { dayTitle } from '../diet/days';
import type { CycleDay } from './hooks';

const FLOW_LABEL: Record<(typeof CYCLE_FLOWS)[number], string> = { spotting: 'Spotting', light: 'Light', medium: 'Medium', heavy: 'Heavy', unspecified: 'Period' };

/**
 * Period days (B-7): mark the shown day by hand with its flow, or take the mark off (with Undo). The
 * marked days shade the weight chart so changes across the cycle are visible. Only shown when the
 * user turned cycle markers on; never shared and never seen by an agent.
 */
export const CycleMarks = memo(function CycleMarks({ engine, day, marks }: { engine: Engine; day: string; marks: readonly CycleDay[] }) {
  const t = useTheme();
  const mark = marks.find((m) => m.day === day) ?? null;
  return (
    <View style={{ gap: t.space.sm }}>
      <Kicker>Period days</Kicker>
      <Label>{`${dayTitle(day)}${mark ? `: ${FLOW_LABEL[mark.flow as keyof typeof FLOW_LABEL] ?? mark.flow}` : ''}`}</Label>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }} accessibilityLabel="Flow">
        {CYCLE_FLOWS.map((f) => (
          <Chip key={f} label={FLOW_LABEL[f]} active={mark?.flow === f} onPress={() => void quiet(engine, 'log_cycle_marker', { day, flow: f })} />
        ))}
        {mark ? <Chip label="Not a period day" onPress={() => void undoable(engine, 'delete_cycle_marker', { markerId: mark.id }, `Took the mark off ${dayTitle(day).toLowerCase()}`)} /> : null}
      </View>
      <Label>{`${marks.length} marked ${marks.length === 1 ? 'day' : 'days'} in this range. Only you see these.`}</Label>
    </View>
  );
});
