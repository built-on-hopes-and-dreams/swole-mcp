import { useState } from 'react';
import { router } from 'expo-router';
import { View } from 'react-native';
import type { Weekday } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { GroupRow } from '../../ui/FormGroup';
import { NavRow } from '../../ui/NavRow';
import { ProblemText } from '../../ui/ProblemText';
import { SelectField } from '../../ui/SelectField';
import { Body } from '../../ui/Text';
import { WeekDays } from '../../ui/WeekDays';
import { giveDay } from './form';

type Week = Partial<Record<Weekday, string>>;
/** Up to this many templates all have their row; with more, only those in use, and the rest are added. */
const ALL_SHOWN = 4;

/** Which template on which weekday (ADR 0098): a row per template with the seven days, lit where it is done. A day has one template, so a tap on one that another has moves it here. */
export function WeekPlan({ week, templates, onChange, error }: { week: Week; templates: readonly { id: string; name: string }[]; onChange: (week: Week) => void; error: string | null }) {
  const t = useTheme();
  // A template stays once it had a day here, so taking its last one off doesn't take its row away.
  const [added, setAdded] = useState<readonly string[]>(() => Object.values(week));
  const used = new Set(Object.values(week));
  const gone = [...used].filter((id) => !templates.some((x) => x.id === id));
  const rows = [...(templates.length <= ALL_SHOWN ? templates : templates.filter((x) => used.has(x.id) || added.includes(x.id))), ...gone.map((id) => ({ id, name: 'Deleted template' }))];
  const others = templates.filter((x) => !rows.includes(x));
  return (
    <>
      {rows.map((x) => (
        <GroupRow key={x.id}>
          <View style={{ gap: t.space.sm }}>
            <Body weight="700" numberOfLines={2}>
              {x.name}
            </Body>
            <WeekDays
              of={x.name}
              on={(d) => week[d] === x.id}
              taken={(d) => (week[d] === undefined ? null : (rows.find((r) => r.id === week[d])?.name ?? null))}
              // A deleted one only gives its days back.
              off={gone.includes(x.id) ? (d) => week[d] !== x.id : undefined}
              onPress={(d) => {
                setAdded([...new Set([...added, ...used, x.id])]);
                onChange(giveDay(week, d, x.id));
              }}
            />
          </View>
        </GroupRow>
      ))}
      {others.length ? (
        <SelectField label="Add" value={null} placeholder="Pick a template" options={others.map((x) => ({ value: x.id, label: x.name }))} onChange={(id) => setAdded([...added, id])} />
      ) : null}
      {templates.length === 0 ? <NavRow glyph="plus" tone="accent" title="New template" onPress={() => router.push('/library/templates')} /> : null}
      {error ? (
        <GroupRow>
          <ProblemText text={error} />
        </GroupRow>
      ) : null}
    </>
  );
}
