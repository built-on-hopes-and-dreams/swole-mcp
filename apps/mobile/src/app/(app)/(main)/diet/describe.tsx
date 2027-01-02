import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { scaled } from '@swole/shared';
import { undoableAll } from '../../../../features/diet/actions';
import { atOnDay, dayInWords, today, useShownDay } from '../../../../features/diet/days';
import { describeReader, draftAmount, draftItem, draftsFor, readyDrafts, type DescribeDraft } from '../../../../features/diet/describe';
import { basisAmountText, basisCellUnit, basisName, basisToSI, energyText, siToBasis } from '../../../../features/diet/format';
import { useDietUnits, useHideNumbers } from '../../../../features/diet/hooks';
import { MealChips, useMeal } from '../../../../features/diet/MealChips';
import { amountAmong, portionsOf } from '../../../../features/diet/servings';
import { useDebounced } from '../../../../lib/useDebounced';
import { useTheme } from '../../../../theme/ThemeProvider';
import { PrimaryButton } from '../../../../ui/Button';
import { Field } from '../../../../ui/Field';
import { CellField } from '../../../../ui/CellField';
import { IconButton } from '../../../../ui/IconButton';
import { NumberCell } from '../../../../ui/NumberCell';
import { Screen } from '../../../../ui/Screen';
import { GroupRow } from '../../../../ui/FormGroup';
import { Section } from '../../../../ui/Section';
import { SelectField } from '../../../../ui/SelectField';
import { Body, Label } from '../../../../ui/Text';
import { TextButton } from '../../../../ui/TextButton';
import { useUserScope } from '../../../../user/UserScope';

const BASIS = 'basis';
const HINT = { said: undefined, usual: 'Usual amount', check: 'Check the amount' } as const;

/**
 * Describe (lifestyle 2.10, D-5, ADR 0121): type or dictate what you ate ("do roti, ek katori dal"; the keyboard's microphone
 * dictates), and each food stands below as it is said, with its match, its portion and how many to change; Add logs them all. On
 * every phone, offline, with nothing to download.
 */
export default function Describe() {
  const t = useTheme();
  const params = useLocalSearchParams<{ slot?: string }>();
  const day = useShownDay();
  const { engine } = useUserScope();
  const units = useDietUnits();
  const hide = useHideNumbers();
  const { slots, slot, pick } = useMeal(day, params.slot ?? null);
  const [text, setText] = useState('');
  const said = useDebounced(text, 250);
  const [drafts, setDrafts] = useState<DescribeDraft[]>([]);
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const [adding, setAdding] = useState(false);
  // Read once the screen stands, so that the first word doesn't wait for it.
  useEffect(() => {
    const soon = setTimeout(describeReader, 300);
    return () => clearTimeout(soon);
  }, []);
  useEffect(() => setDrafts((before) => draftsFor(engine, said, today(), before)), [engine, said]);
  const shown = useMemo(() => drafts.filter((d) => !removed.has(d.key)), [drafts, removed]);
  const update = (key: string, patch: Partial<DescribeDraft>) => setDrafts((d) => d.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  const ready = readyDrafts(shown);
  const energyOf = (d: DescribeDraft): number | null => {
    const f = d.pick != null ? d.matches[d.pick]! : null;
    return f?.energyJ != null ? scaled({ energy_j: f.energyJ }, f, draftAmount(d)).energy_j! : null;
  };
  const addAll = async () => {
    if (!slot || !ready.length || adding) return;
    setAdding(true);
    const logged = await undoableAll(
      engine,
      [{ name: 'log_food', input: { items: ready.map(draftItem), at: atOnDay(day, engine.now(), slot.usualTime), mealSlotId: slot.id, origin: 'words' } }],
      `Logged ${ready.length} ${ready.length === 1 ? 'food' : 'foods'}`,
    );
    setAdding(false);
    // Not logged: what was described stays, to try again.
    if (logged) router.back();
  };
  const settled = said === text;
  return (
    <Screen
      title={`Describe, ${dayInWords(day)}`}
      about="Read on this phone, offline."
      footer={shown.length ? <PrimaryButton label={ready.length === 1 ? 'Add 1 food' : `Add ${ready.length} foods`} disabled={!ready.length || !settled || adding} onPress={() => void addAll()} /> : null}
    >
      <View style={{ gap: t.space.lg }}>
        <MealChips slots={slots} value={slot?.id ?? null} onPick={pick} />
        <Field label="What did you eat?" value={text} onChangeText={setText} placeholder="2 rotis, a katori of dal and 150 g chicken curry" multiline maxLength={400} autoFocus />
        {settled && text.trim() && !shown.length ? <Body tone="muted" accessibilityLiveRegion="polite">No food in that yet</Body> : null}
        {shown.map((d) => {
          const f = d.pick != null ? d.matches[d.pick]! : null;
          const energy = energyOf(d);
          const listed = f ? portionsOf(f) : [];
          // A measure worked out from what was said (a bowl of it) stands with the others.
          const portions = d.portion && !listed.some((p) => p.label === d.portion!.label) ? [d.portion, ...listed] : listed;
          return (
            <Section
              key={d.key}
              title={`“${d.said.words}”`}
              end={<IconButton glyph="trash" accessibilityLabel={`Remove ${d.said.food}`} onPress={() => setRemoved((x) => new Set(x).add(d.key))} />}
            >
              {f ? (
                <>
                  <SelectField
                    label="Food"
                    value={String(d.pick)}
                    options={d.matches.map((m, i) => ({ value: String(i), label: m.name }))}
                    onChange={(i) => update(d.key, { pick: Number(i), ...amountAmong(d.matches[Number(i)]!, d.said, d.matches) })}
                  />
                  <SelectField
                    label="Portion"
                    value={d.portion ? d.portion.label : BASIS}
                    options={[...portions.map((p) => ({ value: p.label, label: p.label, detail: basisAmountText(p.basisAmount, f.basisUnit, units) })), { value: BASIS, label: basisName(f.basisUnit, units) }]}
                    onChange={(label) => {
                      const portion = portions.find((p) => p.label === label) ?? null;
                      update(d.key, { portion, quantity: portion ? (d.portion ? d.quantity : 1) : Math.round(draftAmount(d) * 10) / 10, from: 'said' });
                    }}
                  />
                  <CellField label={d.portion ? 'How many' : 'How much'} hint={HINT[d.from]}>
                    <NumberCell
                      key={`${d.key}-${d.pick}-${d.portion?.label ?? BASIS}`}
                      si={d.portion ? d.quantity : basisToSI(d.quantity, f.basisUnit)}
                      unit={d.portion ? null : basisCellUnit(f.basisUnit, units)}
                      fraction={!!d.portion || f.basisUnit === 'unit'}
                      locked={false}
                      label={`${f.name} amount`}
                      group="describe"
                      onCommit={(si) => si != null && si > 0 && update(d.key, { quantity: d.portion ? si : siToBasis(si, f.basisUnit), from: 'said' })}
                    />
                  </CellField>
                  <GroupRow>
                    <Body>{`${basisAmountText(draftAmount(d), f.basisUnit, units)}${energy == null ? '' : ` · ${energyText(energy, units.energy, hide)}`}`}</Body>
                  </GroupRow>
                </>
              ) : (
                <GroupRow>
                  <Label>No match</Label>
                  <TextButton label="Search instead" onPress={() => router.push({ pathname: '/diet/log', params: slot ? { slot: slot.id } : {} })} />
                </GroupRow>
              )}
            </Section>
          );
        })}
      </View>
    </Screen>
  );
}
