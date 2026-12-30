import { useState } from 'react';
import { router } from 'expo-router';
import { View } from 'react-native';
import type { SwoleGptReview, SwoleGptRule } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../../ui/Button';
import { ChipChoice } from '../../ui/ChipSelect';
import { NavRow } from '../../ui/NavRow';
import { PageNote } from '../../ui/PageNote';
import { ProblemText } from '../../ui/ProblemText';
import { SaveButton, useSave } from '../../ui/SaveButton';
import { Screen } from '../../ui/Screen';
import { Section } from '../../ui/Section';
import { TextButton } from '../../ui/TextButton';
import { ToggleRow } from '../../ui/ToggleRow';
import { ruleLine } from '../exercises/progression';
import { useProfile } from '../profile/data';
import { NOTHING_CHOSEN, saveOf, unsettled, withOffer, type Both, type Choices } from './choices';
import { useGiveUp, useSaveImport } from './data';
import { amountRows, dayWords, spanWords, timeWords } from './words';

const KEEP: { value: Both; label: string }[] = [
  { value: 'both', label: 'Keep both' },
  { value: 'swole', label: 'Only Swole’s' },
];
const NO_RULE = { none: 'Swole has no rule like it', has_rule: 'It has a rule in Swole already' } as const;

/** Everything the import would do, before it does it: what comes over, what is theirs to choose, what changes and what stays behind. */
export function Review({ review: r, failure }: { review: SwoleGptReview; failure: string | null }) {
  const t = useTheme();
  const { units } = useProfile();
  const [c, setC] = useState<Choices>(NOTHING_CHOSEN);
  const saving = useSaveImport();
  const giveUp = useGiveUp();
  const adds = amountRows(r.adds);
  const save = useSave(unsettled(r, c), () => saving.mutateAsync(saveOf(r, c)));
  const leave = useSave(null, () => giveUp.mutateAsync());
  return (
    <Screen
      title="SwoleGPT"
      footer={adds.length ? <SaveButton save={{ ...save, why: save.why ?? failure }} label="Bring it over" busy={saving.isPending} /> : <SaveButton save={leave} label="Done" busy={giveUp.isPending} />}
    >
      <PageNote>{adds.length ? spanWords(r.from, r.to) : 'Everything from SwoleGPT is in Swole already.'}</PageNote>
      <View style={{ gap: t.space.lg }}>
        {adds.length ? (
          <Section title="Coming over">
            {adds.map((a) => (
              <NavRow key={a.key} title={a.name} value={a.count} />
            ))}
          </Section>
        ) : null}
        {r.overlaps.length ? (
          <Section title="Workouts in both apps" end={<ForAll count={r.overlaps.length} onPick={(v) => setC((x) => ({ ...x, overlaps: Object.fromEntries(r.overlaps.map((o) => [o.id, v])) }))} />}>
            {r.overlaps.map((o) => (
              <ChipChoice key={o.id} label={`${o.old.name} and ${o.swole.name}`} hint={timeWords(o.old.startedAt)} options={KEEP} value={c.overlaps[o.id] ?? null} onChange={(v) => setC((x) => ({ ...x, overlaps: { ...x.overlaps, [o.id]: v } }))} />
            ))}
          </Section>
        ) : null}
        {r.foodDays.length ? (
          <Section title="Food in both apps" end={<ForAll count={r.foodDays.length} onPick={(v) => setC((x) => ({ ...x, foodDays: Object.fromEntries(r.foodDays.map((d) => [d.day, v])) }))} />}>
            {r.foodDays.map((d) => (
              <ChipChoice key={d.day} label={dayWords(d.day)} hint={`${d.old} from SwoleGPT, ${d.swole} in Swole`} options={KEEP} value={c.foodDays[d.day] ?? null} onChange={(v) => setC((x) => ({ ...x, foodDays: { ...x.foodDays, [d.day]: v } }))} />
            ))}
          </Section>
        ) : null}
        {r.countsAll || !adds.length ? null : (
          <Section title="Totals and records">
            <ChipChoice
              label="Warm-ups and cool-downs"
              about="SwoleGPT counted them in your totals and records. Swole counts them only when you say so, and you can change it later in Training."
              options={[
                { value: 'count', label: 'Count' },
                { value: 'skip', label: 'Don’t count' },
              ]}
              value={c.countAll === null ? null : c.countAll ? 'count' : 'skip'}
              onChange={(v) => setC((x) => ({ ...x, countAll: v === 'count' }))}
            />
          </Section>
        )}
        {r.offers.length ? (
          <Section title="Progression rules" about="The two apps work out the next target differently, so no rule comes over by itself. Turn on the ones you want.">
            {r.offers.map((o) => {
              const name = [o.exercise, o.template].filter(Boolean).join(' · ');
              return o.rule ? (
                <ToggleRow key={o.id} label={name} detail={`${ruleLine(o.rule, { metrics: o.metrics as never }, units)}${o.why === 'without_deload' ? ', with no lighter workout' : ''}\nWas: ${o.was}`} checked={c.offers.includes(o.id)} onToggle={() => setC((x) => ({ ...x, offers: withOffer(r, x.offers, o.id) }))} />
              ) : (
                <NavRow key={o.id} title={name} detail={`${NO_RULE[o.why === 'has_rule' ? 'has_rule' : 'none']}\nWas: ${o.was}`} />
              );
            })}
          </Section>
        ) : null}
        <Rules title="What changes" rules={r.changed} />
        <Rules title="What stays behind" rules={r.left} />
        {adds.length ? <ProblemText text={leave.why} /> : null}
        {adds.length ? <GhostButton label="Don’t bring it over" tone="danger" disabled={giveUp.isPending} onPress={leave.press} /> : null}
      </View>
    </Screen>
  );
}

/** One answer for all of a long list. */
function ForAll({ count, onPick }: { count: number; onPick: (v: Both) => void }) {
  const t = useTheme();
  if (count < 2) return null;
  return (
    <View style={{ flexDirection: 'row', gap: t.space.md }}>
      {KEEP.map((k) => (
        <TextButton key={k.value} label={k.value === 'both' ? 'All: both' : 'All: Swole’s'} accessibilityLabel={`${k.label}, for all ${count}`} onPress={() => onPick(k.value)} />
      ))}
    </View>
  );
}

/** Each rule that was used and how often; its places are a tap away. */
function Rules({ title, rules }: { title: string; rules: readonly SwoleGptRule[] }) {
  if (!rules.length) return null;
  return (
    <Section title={title}>
      {rules.map((x) => (
        <NavRow key={x.rule} title={x.title} value={x.count.toLocaleString('en')} onPress={() => router.push({ pathname: '/profile/swolegpt/changes', params: { rule: x.rule, title: x.title } })} />
      ))}
    </Section>
  );
}
