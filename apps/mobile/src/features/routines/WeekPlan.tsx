import { useMemo, useRef, useState } from 'react';
import { router } from 'expo-router';
import { WEEKDAYS, type Template, type Weekday } from '@swole/shared';
import { GroupRow } from '../../ui/FormGroup';
import { NavRow } from '../../ui/NavRow';
import { ProblemText } from '../../ui/ProblemText';
import { WeekDays } from '../../ui/WeekDays';
import { TemplateSheet, useTemplateSheet } from '../templates/TemplateSheet';
import { templateName } from './format';
import { daysLabel, giveDays, placed, type RoutineForm } from './form';

type Week = RoutineForm['weekly'];
type Choice = Pick<Template, 'id' | 'name' | 'exercises'>;

/**
 * Which template on which weekday (ADR 0101): the week is what stands here, always seven days, and a tap on one picks its template.
 * Under it only the templates that have a day.
 */
export function WeekPlan({ week, templates, onChange, error }: { week: Week; templates: readonly Choice[]; onChange: (week: Week) => void; error: string | null }) {
  const open = useTemplateSheet();
  const now = useRef(week);
  now.current = week;
  const names = useMemo(() => new Map(templates.map((x) => [x.id, x.name])), [templates]);
  const nameOf = (id: string) => templateName(names, id);
  const holds = (d: Weekday) => ({ says: week[d] ? nameOf(week[d]) : 'Rest day', glyph: week[d] ? ('dumbbell' as const) : ('plus' as const) });
  const pick = (days: readonly Weekday[], only: string | null) =>
    void open(templates.length, (close) => (
      <DaySheet
        week={week}
        first={days}
        templates={templates}
        nameOf={nameOf}
        onPick={(on, id) => {
          onChange(giveDays(now.current, on, id, only));
          close();
        }}
      />
    ));
  const rows = placed(week);
  if (!templates.length && !rows.length) return <NavRow glyph="plus" tone="accent" title="New template" onPress={() => router.push('/library/templates')} />;
  return (
    <>
      <GroupRow>
        <WeekDays of="" opens on={(d) => week[d] !== undefined} holds={holds} onPress={(d) => pick([d], null)} />
        {error ? <ProblemText text={error} /> : null}
      </GroupRow>
      {rows.map((x) => (
        <NavRow key={x.id} title={nameOf(x.id)} detail={daysLabel(x.days)} onPress={() => pick(x.days, x.id)} />
      ))}
    </>
  );
}

/** The days it is for, lit, and the templates: more days can be lit before one is picked for all of them. */
function DaySheet({ week, first, templates, nameOf, onPick }: { week: Week; first: readonly Weekday[]; templates: readonly Choice[]; nameOf: (id: string) => string; onPick: (days: Weekday[], id: string | null) => void }) {
  const [on, setOn] = useState<readonly Weekday[]>(first);
  const has = new Set(on.map((d) => week[d] ?? null));
  return (
    <TemplateSheet
      kicker="Workout on"
      title={daysLabel(on)}
      head={
        <WeekDays
          of="For"
          on={(d) => on.includes(d)}
          // Which days have one already, once any has.
          holds={placed(week).length ? (d) => ({ says: week[d] ? `now ${nameOf(week[d])}` : '', glyph: week[d] ? 'dumbbell' : null }) : undefined}
          // One day at least: with none lit there is nothing to pick for.
          onPress={(d) => setOn(!on.includes(d) ? WEEKDAYS.filter((x) => x === d || on.includes(x)) : on.length > 1 ? on.filter((x) => x !== d) : on)}
        />
      }
      templates={templates}
      picked={has.size === 1 ? [...has][0] : undefined}
      none="Rest day"
      onPick={(id) => onPick([...on], id)}
    />
  );
}
