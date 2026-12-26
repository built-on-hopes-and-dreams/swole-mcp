import * as Device from 'expo-device';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { ASSISTANT_MIN_MEMORY_BYTES, nearestSlot, scaled } from '@swole/shared';
import { undoableAll } from '../../../../features/diet/actions';
import { atOnDay, dayInWords, today, useShownDay } from '../../../../features/diet/days';
import { amountFor, describe, describeOffered, draftsFor, readyDrafts, type DescribeDraft } from '../../../../features/diet/describe';
import { useFoodMeaningSource } from '../../../../features/diet/useFoodMeaning';
import { basisAmountText, basisCellUnit, basisToSI, energyText, siToBasis } from '../../../../features/diet/format';
import { useDietUnits, useFoodDay, useHideNumbers } from '../../../../features/diet/hooks';
import { useAssistant } from '../../../../features/exercises/useAssistant';
import { ModelLine } from '../../../../features/models/ModelLine';
import { useTheme } from '../../../../theme/ThemeProvider';
import { PrimaryButton } from '../../../../ui/Button';
import { Chip } from '../../../../ui/Chip';
import { Field } from '../../../../ui/Field';
import { CellField } from '../../../../ui/CellField';
import { IconButton } from '../../../../ui/IconButton';
import { NumberCell } from '../../../../ui/NumberCell';
import { Screen } from '../../../../ui/Screen';
import { GroupRow } from '../../../../ui/FormGroup';
import { Section } from '../../../../ui/Section';
import { SelectField } from '../../../../ui/SelectField';
import { NavList } from '../../../../ui/NavRow';
import { Body, Label } from '../../../../ui/Text';
import { useUserScope } from '../../../../user/UserScope';
import { ChipWrap } from '../../../../ui/ChipWrap';

/**
 * Describe (lifestyle 2.10, D-5): type or dictate what you ate ("2 rotis, a bowl of dal and 150 g
 * chicken curry", "do roti, ek katori dal"; Android's keyboard microphone dictates), get draft entries
 * with each match and amount to change, and Add all. On the phone, offline, with the on-device
 * assistant (ADR 0027); on a phone below its memory floor the screen says why it isn't offered.
 */
export default function Describe() {
  const t = useTheme();
  const params = useLocalSearchParams<{ slot?: string }>();
  const day = useShownDay();
  const memory = Device.totalMemory ?? null;
  if (!describeOffered(memory))
    return (
      <Screen title={`Describe, ${dayInWords(day)}`} about="Read on this phone, offline.">
        <View style={{ gap: t.space.md }}>
          <Body>{`Describe needs the on-device assistant, which needs at least ${Math.round(ASSISTANT_MIN_MEMORY_BYTES / 1024 ** 3)} GB of memory. This phone has ${memory == null ? 'an unknown amount' : `${(memory / 1024 ** 3).toFixed(1)} GB`}, so it isn't offered here.`}</Body>
          <Label>Search, scan and quick add work on every phone.</Label>
          <PrimaryButton label="Search instead" onPress={() => router.replace({ pathname: '/diet/log', params: params.slot ? { slot: params.slot } : {} })} />
        </View>
      </Screen>
    );
  return <DescribeForm day={day} slotParam={params.slot ?? null} />;
}

function DescribeForm({ day, slotParam }: { day: string; slotParam: string | null }) {
  const t = useTheme();
  const { engine } = useUserScope();
  const assistant = useAssistant();
  const meaning = useFoodMeaningSource();
  const units = useDietUnits();
  const hide = useHideNumbers();
  const slots = useFoodDay(day).data?.mealSlots ?? [];
  const [picked, setPicked] = useState(slotParam);
  const slot = slots.find((s) => s.id === picked) ?? nearestSlot(slots, atOnDay(day, engine.now()));
  const [text, setText] = useState('');
  const [state, setState] = useState<'idle' | 'thinking' | 'failed'>('idle');
  const [drafts, setDrafts] = useState<DescribeDraft[]>([]);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const find = async () => {
    if (!assistant || !text.trim()) return;
    abort.current?.abort();
    const a = new AbortController();
    abort.current = a;
    setState('thinking');
    try {
      const answer = await describe(assistant, text.trim(), a.signal);
      if (a.signal.aborted) return;
      if (!answer) return setState('failed');
      const next = await draftsFor(engine, answer, today(), meaning);
      if (a.signal.aborted) return;
      setDrafts(next);
      setState('idle');
    } catch (e) {
      if (a.signal.aborted) return;
      setState('failed');
      if (!(e instanceof Error)) throw e;
    }
  };
  const update = (key: string, patch: Partial<DescribeDraft>) => setDrafts((d) => d.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const ready = readyDrafts(drafts);
  const addAll = async () => {
    if (!slot || !ready.length) return;
    const logged = await undoableAll(
      engine,
      [
        {
          name: 'log_food',
          input: {
            items: ready.map((d) => {
              const f = d.matches[d.pick!]!;
              return d.portion ? { foodId: f.id, portionId: d.portion.id, quantity: d.quantity } : { foodId: f.id, amount: d.quantity };
            }),
            at: atOnDay(day, engine.now(), slot.usualTime),
            mealSlotId: slot.id,
            origin: 'words',
          },
        },
      ],
      `Logged ${ready.length} ${ready.length === 1 ? 'food' : 'foods'}`,
    );
    // Not logged: what was described stays, to try again.
    if (logged) router.back();
  };
  return (
    <Screen title={`Describe, ${dayInWords(day)}`} about="Read on this phone, offline." footer={drafts.length ? <PrimaryButton label={`Add all (${ready.length})`} disabled={!ready.length} onPress={() => void addAll()} /> : null}>
      <View style={{ gap: t.space.lg }}>
        {!assistant ? <NavList><ModelLine kind="assistant" title="On-device assistant" idle="Off" startLabel="Turn on" /></NavList> : null}
        <ChipWrap label="Meal">
          {slots.map((s) => (
            <Chip key={s.id} label={s.name} active={slot?.id === s.id} onPress={() => setPicked(s.id)} />
          ))}
        </ChipWrap>
        <Field label="What did you eat?" value={text} onChangeText={setText} placeholder="2 rotis, a katori of dal and 150 g chicken curry" multiline maxLength={400} autoFocus />
        <PrimaryButton label={state === 'thinking' ? 'Reading…' : 'Find the foods'} disabled={!assistant || !text.trim() || state === 'thinking'} onPress={() => void find()} />
        {state === 'failed' ? <Label tone="ink">The assistant couldn't read that. Try shorter, one food at a time, or search.</Label> : null}
        {drafts.map((d) => {
          const f = d.pick != null ? d.matches[d.pick]! : null;
          const portion = d.portion;
          const amount = f ? (portion ? d.quantity * portion.basisAmount : d.quantity) : 0;
          const energy = f?.energyJ != null ? scaled({ energy_j: f.energyJ }, f, amount).energy_j! : null;
          return (
            <Section
              key={d.key}
              title={`“${d.said.amount} ${d.said.unit} ${d.said.query}”`}
              end={<IconButton glyph="trash" accessibilityLabel={`Remove ${d.said.query}`} onPress={() => setDrafts((x) => x.filter((y) => y.key !== d.key))} />}
            >
              {f ? (
                <>
                  <SelectField
                    label="Food"
                    value={String(d.pick)}
                    options={d.matches.map((m, i) => ({ value: String(i), label: m.name }))}
                    onChange={(i) => update(d.key, { pick: Number(i), ...amountFor(engine, d.matches[Number(i)]!, d.said) })}
                  />
                  <CellField
                    label={portion ? `How many ${portion.label.toLowerCase()}` : 'How much'}
                    hint={d.check ? 'Check the amount. It isn’t added until you do' : undefined}
                  >
                    <NumberCell
                      key={`${d.key}-${d.pick}`}
                      si={portion ? d.quantity : basisToSI(d.quantity, f.basisUnit)}
                      unit={portion ? null : basisCellUnit(f.basisUnit, units)}
                      fraction={!!portion || f.basisUnit === 'unit'}
                      locked={false}
                      label={`${f.name} amount`}
                      group="describe"
                      onCommit={(si) => si != null && si > 0 && update(d.key, { quantity: portion ? si : siToBasis(si, f.basisUnit), check: false })}
                    />
                  </CellField>
                  <GroupRow>
                    <Label>{`${basisAmountText(amount, f.basisUnit, units)}${energy == null ? '' : ` · ${energyText(energy, units.energy, hide)}`}`}</Label>
                  </GroupRow>
                </>
              ) : (
                <GroupRow>
                  <Body tone="muted">No match</Body>
                </GroupRow>
              )}
            </Section>
          );
        })}
      </View>
    </Screen>
  );
}
