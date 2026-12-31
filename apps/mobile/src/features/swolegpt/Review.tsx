import { useState } from 'react';
import { router } from 'expo-router';
import { View } from 'react-native';
import type { ResolvedUnits, SwoleGptReview, SwoleGptRule } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../../ui/Button';
import { ChipChoice } from '../../ui/ChipSelect';
import { FoldGroups, type Fold } from '../../ui/FoldGroups';
import { NavRow } from '../../ui/NavRow';
import { PageNote } from '../../ui/PageNote';
import { ProblemText } from '../../ui/ProblemText';
import { SaveButton, useSave } from '../../ui/SaveButton';
import { Screen } from '../../ui/Screen';
import { Section } from '../../ui/Section';
import { ToggleRow } from '../../ui/ToggleRow';
import type { ExerciseLibrary } from '../exercises/library';
import { exerciseGlyph } from '../exercises/present';
import { ruleLine } from '../exercises/progression';
import { useProfile } from '../profile/data';
import { ASKS, NOTHING_CHOSEN, saveOf, unsettled, withOffer, type Both, type Choices } from './choices';
import { useGiveUp, useSaveImport } from './data';
import { amountRows, dayWords, spanWords } from './words';
import { useUserScope } from '../../user/UserScope';
import { useMoment } from '../../lib/clock';

const KEEP: { value: Both; label: string }[] = [
  { value: 'both', label: 'Keep both' },
  { value: 'swole', label: 'Only Swole’s' },
];
const COUNT: { value: 'count' | 'skip'; label: string }[] = [
  { value: 'count', label: 'Count' },
  { value: 'skip', label: 'Don’t count' },
];
const NO_RULE = { none: 'Swole has no rule like it', has_rule: 'It has a rule in Swole already' } as const;

/** Everything the import would do, before it does it: what comes over, what is theirs to choose, what changes and what stays behind. */
export function Review({ review: r, failure }: { review: SwoleGptReview; failure: string | null }) {
  const t = useTheme();
  const when = useMoment();
  const { units } = useProfile();
  const { library } = useUserScope();
  const [c, setC] = useState<Choices>(NOTHING_CHOSEN);
  const saving = useSaveImport();
  const giveUp = useGiveUp();
  const adds = amountRows(r.adds);
  const open = unsettled(r, c);
  const save = useSave(open && ASKS[open], () => saving.mutateAsync(saveOf(r, c)));
  const leave = useSave(null, () => giveUp.mutateAsync());
  if (!adds.length)
    return (
      <Screen title="SwoleGPT" footer={<SaveButton save={leave} label="Done" busy={giveUp.isPending} />}>
        <PageNote>{r.left.length ? 'Nothing more can come over.' : 'Everything from SwoleGPT is in Swole already.'}</PageNote>
        {r.left.length ? <FoldGroups folds={rules('left', 'What stays behind', r.left)} /> : null}
      </Screen>
    );
  return (
    <Screen title="SwoleGPT" footer={<SaveButton save={{ ...save, why: save.why ?? failure }} label="Bring it over" busy={saving.isPending} />}>
      <PageNote>{spanWords(r.from, r.to)}</PageNote>
      <View style={{ gap: t.space.lg }}>
        <Section title="Coming over">
          {adds.map((a) => (
            <NavRow plain="reading" key={a.key} title={a.name} value={a.count} />
          ))}
        </Section>
        <FoldGroups demand={save.tried ? open : null} asked={save.presses} folds={foldsOf(r, c, setC, units, when, library)} />
        <ProblemText text={leave.why} />
        <GhostButton label="Don’t bring it over" tone="danger" disabled={giveUp.isPending} onPress={leave.press} />
      </View>
    </Screen>
  );
}

/** What is theirs to choose, then what they may want to look at: a line each, so all of it is seen at once. */
function foldsOf(r: SwoleGptReview, c: Choices, setC: (next: (c: Choices) => Choices) => void, units: ResolvedUnits, when: (iso: string) => string, library: Pick<ExerciseLibrary, 'get'>): Fold[] {
  const twice = (id: 'overlaps' | 'foodDays', title: string, all: readonly { id: string; label: string; hint: string }[]): Fold[] => {
    if (!all.length) return [];
    const left = all.filter((x) => !c[id][x.id]).length;
    const same = sameFor(all.map((x) => x.id), c[id]);
    const put = (more: Record<string, Both>) => setC((x) => ({ ...x, [id]: { ...x[id], ...more } }));
    return [{
      id,
      title,
      summary: left ? `${left} to choose` : same ? KEEP.find((k) => k.value === same)!.label : 'Chosen',
      render: () => (
        <>
          {all.length > 1 ? <ChipChoice label="All of them" options={KEEP} value={same} onChange={(v) => put(Object.fromEntries(all.map((x) => [x.id, v])))} /> : null}
          {all.map((x) => (
            <ChipChoice key={x.id} label={x.label} hint={x.hint} options={KEEP} value={c[id][x.id] ?? null} onChange={(v) => put({ [x.id]: v })} />
          ))}
        </>
      ),
    }];
  };
  return [
    ...twice('overlaps', 'Workouts in both apps', r.overlaps.map((o) => ({ id: o.id, label: `${o.old.name} and ${o.swole.name}`, hint: when(o.old.startedAt) }))),
    ...twice('foodDays', 'Food in both apps', r.foodDays.map((d) => ({ id: d.day, label: dayWords(d.day), hint: `${d.old} from SwoleGPT, ${d.swole} in Swole` }))),
    ...(r.countsAll
      ? []
      : [{
          id: 'countAll',
          title: 'Warm-ups and cool-downs',
          summary: c.countAll === null ? 'To choose' : COUNT[c.countAll ? 0 : 1]!.label,
          render: () => (
            <ChipChoice
              label="In totals and records"
              about="SwoleGPT counted them. Swole counts them only when you say so, and you can change it later in Training."
              options={COUNT}
              value={c.countAll === null ? null : c.countAll ? 'count' : 'skip'}
              onChange={(v) => setC((x) => ({ ...x, countAll: v === 'count' }))}
            />
          ),
        }]),
    ...(r.offers.length
      ? [{
          id: 'offers',
          title: 'Progression rules',
          summary: `${r.offers.filter((o) => o.rule && c.offers.includes(o.id)).length} of ${r.offers.filter((o) => o.rule).length} on`,
          render: () =>
            r.offers.map((o) => {
              const name = [o.exercise, o.template].filter(Boolean).join(' · ');
              return o.rule ? (
                <ToggleRow key={o.id} badge={exerciseGlyph(library.get(o.exerciseId))} label={name} detail={`${ruleLine(o.rule, { metrics: o.metrics as never }, units)}${o.why === 'without_deload' ? ', with no lighter workout' : ''}\nWas: ${o.was}`} checked={c.offers.includes(o.id)} onToggle={() => setC((x) => ({ ...x, offers: withOffer(r, x.offers, o.id) }))} />
              ) : (
                <NavRow badge={exerciseGlyph(library.get(o.exerciseId))} key={o.id} title={name} detail={`${NO_RULE[o.why === 'has_rule' ? 'has_rule' : 'none']}\nWas: ${o.was}`} />
              );
            }),
        }]
      : []),
    ...rules('changed', 'What changes', r.changed),
    ...rules('left', 'What stays behind', r.left),
  ];
}

/** The one answer given for all of them, if there is one. */
const sameFor = (ids: readonly string[], chosen: Record<string, Both>): Both | null => (ids.every((id) => chosen[id] === chosen[ids[0]!]) ? (chosen[ids[0]!] ?? null) : null);

/** Each rule that was used and how often; its places are a tap away. */
const rules = (id: string, title: string, used: readonly SwoleGptRule[]): Fold[] =>
  used.length
    ? [{
        id,
        title,
        summary: used.reduce((n, x) => n + x.count, 0).toLocaleString('en'),
        render: () => used.map((x) => <NavRow plain="reading" key={x.rule} title={x.title} value={x.count.toLocaleString('en')} onPress={() => router.push({ pathname: '/profile/swolegpt/changes', params: { rule: x.rule, title: x.title, list: title } })} />),
      }]
    : [];
