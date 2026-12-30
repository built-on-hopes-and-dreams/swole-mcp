import type { RoutineDay } from '@swole/shared';
import { NavRow } from '../../ui/NavRow';
import { openPreview } from '../workout/preview';
import { STATUS_TEXT } from './format';

/** A workout a routine has on a day, with what became of it. Opens it, to be started for the routine while it is still to do. */
export function PlannedRow({ name, day: d, routineId, of }: { name: string; day: RoutineDay; routineId: string; /** The routine's name, where more than one may show. */ of?: string }) {
  return (
    <NavRow
      badge="calendar"
      title={name}
      detail={[STATUS_TEXT[d.status], of].filter(Boolean).join(' · ')}
      tone={d.status === 'missed' ? 'danger' : 'ink'}
      onPress={() => openPreview(d.templateId, d.occurrence === null ? null : { routineId, occurrence: d.occurrence })}
    />
  );
}
