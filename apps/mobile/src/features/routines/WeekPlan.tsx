import { useState } from 'react';
import { router } from 'expo-router';
import { WEEKDAYS, type Template, type Weekday } from '@swole/shared';
import { GroupRow } from '../../ui/FormGroup';
import { useLive, useLiveValue, type Live } from '../../ui/live';
import { NavRow } from '../../ui/NavRow';
import { ProblemText } from '../../ui/ProblemText';
import { WeekDays } from '../../ui/WeekDays';
import { TemplateSheet, useTemplateSheet } from '../templates/TemplateSheet';
import { templateName } from './format';
import { daysLabel, giveDays, placed, type RoutineForm } from './form';

type Week = RoutineForm['weekly'];
type Choice = Pick<Template, 'id' | 'name' | 'exercises'>;
const namesOf = (templates: readonly Choice[]) => new Map(templates.map((x) => [x.id, x.name]));

/**
 * Which template on which weekday (ADR 0101): the week is what stands here, always seven days, and a tap on one picks its template.
 * Under it only the templates that have a day; a tap on one opens it on its days, which are then given or taken right there.
 */
export function WeekPlan({ week, templates, onChange, error }: { week: Week; templates: readonly Choice[]; onChange: (week: Week) => void; error: string | null }) {
  const open = useTemplateSheet();
  const [liveWeek, choices] = [useLive(week), useLive(templates)];
  const names = namesOf(templates);
  const holds = (d: Weekday) => ({ says: week[d] ? templateName(names, week[d]) : 'Rest day', glyph: week[d] ? ('dumbbell' as const) : ('plus' as const) });
  const pick = (days: readonly Weekday[], own: string | null) =>
    void open(templates.length, (close) => (
      <DaySheet week={liveWeek} templates={choices} first={days} own={own} onGive={(on, id) => onChange(giveDays(liveWeek.get(), on, id))} close={close} />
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
        <NavRow key={x.id} badge="template" title={templateName(names, x.id)} detail={daysLabel(x.days)} onPress={() => pick(x.days, x.id)} />
      ))}
    </>
  );
}

/** The days it is for, lit, and the templates: more days can be lit before one is picked for all of them. `own`: opened as this template, whose days they are. */
function DaySheet({ week: liveWeek, templates: choices, first, own, onGive, close }: { week: Live<Week>; templates: Live<readonly Choice[]>; first: readonly Weekday[]; own: string | null; onGive: (days: readonly Weekday[], id: string | null) => void; close: () => void }) {
  const week = useLiveValue(liveWeek);
  const templates = useLiveValue(choices);
  const names = namesOf(templates);
  const [on, setOn] = useState<readonly Weekday[]>(first);
  const has = new Set(on.map((d) => week[d] ?? null));
  const press = (d: Weekday) => {
    const lit = on.includes(d);
    // One day at least: with none lit there is nothing to pick for.
    if (lit && on.length === 1) return;
    setOn(lit ? on.filter((x) => x !== d) : WEEKDAYS.filter((x) => x === d || on.includes(x)));
    if (own !== null && names.has(own)) onGive([d], lit ? null : own);
  };
  return (
    <TemplateSheet
      kicker="Workout on"
      title={daysLabel(on)}
      head={
        <WeekDays
          of="For"
          on={(d) => on.includes(d)}
          // Which days have one already, once any has.
          holds={placed(week).length ? (d) => ({ says: week[d] ? `now ${templateName(names, week[d])}` : '', glyph: week[d] ? 'dumbbell' : null }) : undefined}
          onPress={press}
        />
      }
      templates={choices}
      picked={has.size === 1 ? [...has][0] : undefined}
      none="Rest day"
      onPick={(id) => {
        onGive(on, id);
        close();
      }}
    />
  );
}
