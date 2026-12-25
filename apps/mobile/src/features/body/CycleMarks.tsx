import { memo } from 'react';
import { CYCLE_FLOWS } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { Section } from '../../ui/Section';
import { SelectField } from '../../ui/SelectField';
import { Label } from '../../ui/Text';
import { quiet, undoable } from '../diet/actions';
import { dayInWords, dayTitle } from '../diet/days';
import type { CycleDay } from './hooks';

const NOT_MARKED = 'none';
const FLOW_LABEL: Record<(typeof CYCLE_FLOWS)[number], string> = { spotting: 'Spotting', light: 'Light', medium: 'Medium', heavy: 'Heavy', unspecified: 'Period' };

/**
 * Period days (B-7): mark the shown day by hand with its flow, or take the mark off (with Undo). The
 * marked days shade the weight chart so changes across the cycle are visible. Only shown when the
 * user turned cycle markers on; never shared and never seen by an agent.
 */
export const CycleMarks = memo(function CycleMarks({ engine, day, marks }: { engine: Engine; day: string; marks: readonly CycleDay[] }) {
  const mark = marks.find((m) => m.day === day) ?? null;
  return (
    <Section title="Period days" about="Only you see these." end={<Label>{`${marks.length} marked`}</Label>}>
      <SelectField
        label={dayTitle(day)}
        value={mark ? mark.flow : NOT_MARKED}
        options={[{ value: NOT_MARKED, label: 'None' }, ...CYCLE_FLOWS.map((f) => ({ value: f as string, label: FLOW_LABEL[f] }))]}
        onChange={(v) => {
          if (v !== NOT_MARKED) void quiet(engine, 'log_cycle_marker', { day, flow: v as (typeof CYCLE_FLOWS)[number] });
          else if (mark) void undoable(engine, 'delete_cycle_marker', { markerId: mark.id }, `Took the mark off ${dayInWords(day)}`);
        }}
      />
    </Section>
  );
});
