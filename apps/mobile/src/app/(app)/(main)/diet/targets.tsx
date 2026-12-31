import { shortDate } from '../../../../lib/dates';
import { confirmPlan } from '../../../../features/diet/confirmPlan';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import {
  DAY_KINDS,
  DIET,
  ENERGY,
  NUTRIENT_IDS,
  TARGETS,
  UNITS,
  addDays,
  ageOnDay,
  dailyEnergyChangeJ,
  type CommandOutput,
  type DayKind,
  type DayTargets,
  type Phase,
  type PlanTargets,
} from '@swole/shared';
import { useQuery } from '../../../../data/query';
import { quiet, savePlan } from '../../../../features/diet/actions';
import { today } from '../../../../features/diet/days';
import { energyText, guardReasons, HIDDEN, pinnedText, rateText, targetsBrief, targetsText, type DietUnits } from '../../../../features/diet/format';
import { useDietUnits, useHideNumbers, useLifestyleSettings, useNutritionPlans } from '../../../../features/diet/hooks';
import { FoldGroups } from '../../../../ui/FoldGroups';
import { NutrientGroups } from '../../../../features/diet/NutrientGroups';
import { DietBasis } from '../../../../features/diet/DietBasis';
import { ProposedPlans } from '../../../../features/diet/ProposedPlans';
import { useProfile } from '../../../../features/profile/data';
import { useTheme } from '../../../../theme/ThemeProvider';
import { SaveButton, useSave } from '../../../../ui/SaveButton';
import { Card, CardTitle } from '../../../../ui/Card';
import { GhostButton } from '../../../../ui/Button';
import { Chip } from '../../../../ui/Chip';
import { CellField } from '../../../../ui/CellField';
import { NumberCell } from '../../../../ui/NumberCell';
import { Screen } from '../../../../ui/Screen';
import { Skeleton } from '../../../../ui/Skeleton';
import { GroupRow } from '../../../../ui/FormGroup';
import { SelectField } from '../../../../ui/SelectField';
import { Body, Label } from '../../../../ui/Text';
import { useDialog } from '../../../../ui/dialog/DialogHost';
import { useUserScope } from '../../../../user/UserScope';
import { Heading, Section } from '../../../../ui/Section';
import { ChipWrap } from '../../../../ui/ChipWrap';
import { whyFailed } from '../../../../ui/notice/notSaved';

type Plan = CommandOutput<'get_nutrition_plan'>['history'][number];
type Activity = (typeof TARGETS.activityFactors)[number];

const ACTIVITY: Record<Activity, string> = { 1.2: 'Sedentary', 1.375: 'Light', 1.55: 'Moderate', 1.725: 'Very active', 1.9: 'Extra active' };
const PHASES: { id: Phase; label: string }[] = [
  { id: 'cut', label: 'Cut' },
  { id: 'maintain', label: 'Maintain' },
  { id: 'gain', label: 'Gain' },
];
const KIND_LABEL: Record<DayKind, string> = { training: 'Training day', rest: 'Rest day', fasting: 'Fasting day' };

/**
 * Targets (lifestyle 2.10, D-6, D-7, X-6): the plan in force with its training, rest and fasting
 * numbers, plans waiting for a confirmation, and history. Recalculate opens the calculator with each
 * formula shown (2.6); the user accepts or edits the numbers and saves from a day on. A plan past the
 * guardrail asks once more before it takes effect. Under 18 there is no cut and no deficit. Swole never
 * changes a target by itself: the expenditure estimate offers "update target to match".
 */
export default function TargetsScreen() {
  const t = useTheme();
  const { edit } = useLocalSearchParams<{ edit?: string }>();
  const day = today();
  const plans = useNutritionPlans(day).data;
  const units = useDietUnits();
  const hide = useHideNumbers();
  const editing = edit ? (plans?.proposed.find((p) => p.id === edit) ?? null) : null;
  const [open, setOpen] = useState<{ from: Plan | null; matchJ?: number } | null>(null);
  const shown = open ?? (editing ? { from: editing } : null);
  return (
    <Screen title="Targets">
      {!plans ? (
        <Skeleton width="100%" height={t.size.skeleton.sheet} />
      ) : shown ? (
        <PlanEditor key={shown.from?.id ?? 'new'} from={shown.from} matchJ={open?.matchJ ?? null} replaces={editing?.id ?? null} units={units} hide={hide} onDone={() => (edit ? router.back() : setOpen(null))} />
      ) : (
        <View style={{ gap: t.space.xl }}>
          <ProposedPlans plans={plans.proposed} units={units} hide={hide} />
          {plans.current ? <PlanCard plan={plans.current} units={units} hide={hide} title="Current plan" /> : <Body tone="muted">No targets yet. The calculator proposes them from your weight, height, age and activity.</Body>}
          <View style={{ flexDirection: 'row', gap: t.space.sm }}>
            <GhostButton label="Recalculate" tone="accent" solid style={{ flex: 1 }} onPress={() => setOpen({ from: null })} />
            {plans.current ? <GhostButton label="Edit" style={{ flex: 1 }} onPress={() => setOpen({ from: plans.current })} /> : null}
          </View>
          <Expenditure units={units} hide={hide} onMatch={(matchJ) => setOpen({ from: plans.current, matchJ })} />
          <DietBasis />
          {plans.history.length > 1 ? (
            <View style={{ gap: t.space.sm }}>
              <Heading title="History" />
              {plans.history
                .filter((p) => p.id !== plans.current?.id)
                .map((p) => (
                  <PlanCard key={p.id} plan={p} units={units} hide={hide} title={`From ${shortDate(p.effectiveFrom)}`} />
                ))}
            </View>
          ) : null}
        </View>
      )}
    </Screen>
  );
}

function PlanCard({ plan, units, hide, title }: { plan: Plan; units: DietUnits; hide: boolean; title: string }) {
  return (
    <Card>
      <CardTitle title={title} />
      <Body weight="700">{`${PHASES.find((p) => p.id === plan.phase)?.label ?? plan.phase} from ${shortDate(plan.effectiveFrom)}${plan.rateKgPerWeek ? ` · ${rateText(plan.rateKgPerWeek, units, hide)}` : ''}`}</Body>
      {DAY_KINDS.map((k) => {
        const d = plan.targets[k]!;
        return <Label key={k} tone="ink">{`${KIND_LABEL[k]}: ${targetsText(d, units, hide)}`}</Label>;
      })}
      {plan.pinned.length ? <Label>{pinnedText(plan.pinned)}</Label> : null}
    </Card>
  );
}

/** D-7: expenditure from the weight trend and the log, with its range, and an offer to set targets to match (never applied by itself). */
function Expenditure({ units, hide, onMatch }: { units: DietUnits; hide: boolean; onMatch: (energyJ: number) => void }) {
  const t = useTheme();
  const { engine } = useUserScope();
  const day = today();
  const s = useQuery(engine, 'get_nutrition_summary', { fromDay: addDays(day, -(ENERGY.expenditureWindowDays - 1)), toDay: day }).data;
  if (!s) return <Skeleton width="100%" height={t.size.skeleton.stat} />;
  const e = s.expenditure as { energyJ?: number; lowJ?: number; highJ?: number; notYet?: boolean; completeDays: number; weighInDays: number; needs?: { completeDays: number; weighInDays: number } };
  return (
    <Card>
      <CardTitle title="Energy you spend" />
      {e.energyJ != null ? (
        <>
          <Body weight="700">{hide ? HIDDEN : `${energyText(e.energyJ, units.energy, false)} a day (${energyText(e.lowJ!, units.energy, false)}–${energyText(e.highJ!, units.energy, false)})`}</Body>
          <GhostButton label="Update targets to match" onPress={() => onMatch(e.energyJ!)} />
        </>
      ) : (
        <Label>{`${Math.min(e.completeDays, e.needs!.completeDays)} of ${e.needs!.completeDays} complete days, ${Math.min(e.weighInDays, e.needs!.weighInDays)} of ${e.needs!.weighInDays} weigh-in days`}</Label>
      )}
      {s.steps ? <Label>{`${Math.round(s.steps.mean).toLocaleString()} steps a day`}</Label> : null}
    </Card>
  );
}

const emptyDay = (): DayTargets => ({ energyJ: 0, proteinG: 0, fatG: 0, carbohydrateG: 0, fibreG: 0, waterM3: null });

/**
 * The calculator and the plan's numbers (2.6). The calculator (calculate_targets) shows each formula
 * with its numbers; "Use these" fills the numbers below, which the user can edit before saving.
 */
function PlanEditor({ from, matchJ, replaces, units, hide, onDone }: { from: Plan | null; matchJ: number | null; replaces: string | null; units: DietUnits; hide: boolean; onDone: () => void }) {
  const t = useTheme();
  const { engine } = useUserScope();
  const dialog = useDialog();
  const { profile, units: resolved } = useProfile();
  const settings = useLifestyleSettings();
  const day = today();
  const minor = profile.birthDate ? ageOnDay(profile.birthDate, day) < TARGETS.adultAge : false;
  const [phase, setPhase] = useState<Phase>((from?.phase as Phase) ?? 'maintain');
  // The user picks the activity step (2.6); nothing is calculated until they have. A stored one is theirs from before.
  const [picked, setActivity] = useState<Activity | null>(null);
  const activity = picked ?? (settings?.activityFactor as Activity | null | undefined) ?? null;
  const [rate, setRate] = useState<number | null>(from ? from.rateKgPerWeek : null);
  const [proteinPerKg, setProteinPerKg] = useState<number | null>(null);
  const [method, setMethod] = useState<'mifflin_st_jeor' | 'katch_mcardle'>('mifflin_st_jeor');
  // "Update target to match" (D-7): training and rest energy become the estimate plus the plan's rate; the user saves it.
  const [targets, setTargets] = useState<PlanTargets>(() => {
    const base = from ? (from.targets as PlanTargets) : { training: emptyDay(), rest: emptyDay(), fasting: emptyDay() };
    if (matchJ == null) return base;
    const energyJ = matchJ + dailyEnergyChangeJ(from?.rateKgPerWeek ?? 0);
    return { ...base, training: { ...base.training, energyJ }, rest: { ...base.rest, energyJ } };
  });
  const [pinned, setPinned] = useState<string[]>(() => from?.pinned ?? (settings?.dietType ? [...DIET.pinnedByDiet[settings.dietType as keyof typeof DIET.pinnedByDiet]] : []));
  const [effective, setEffective] = useState(from && from.effectiveFrom > day ? from.effectiveFrom : day);
  const calc = useQuery(
    engine,
    'calculate_targets',
    activity == null ? null : ({ day, phase, activityFactor: activity, method, ...(rate != null && rate !== 0 && phase !== 'maintain' ? { rateKgPerWeek: rate } : {}), ...(proteinPerKg != null ? { proteinPerKg } : {}) } as never),
  );
  const result = calc.data as CommandOutput<'calculate_targets'> | null;
  const missing = (calc.error?.detail as { missing?: string[] } | undefined)?.missing;
  const needsBasis = profile.sex !== 'female' && profile.sex !== 'male' && !settings?.calcBasis;
  const use = () => {
    if (!result) return;
    setTargets(result.targets as PlanTargets);
    setRate(result.rateKgPerWeek);
    if (activity != null && settings?.activityFactor !== activity) void quiet(engine, 'update_lifestyle_settings', { activityFactor: activity as 1.2 });
  };
  const setDay = (k: DayKind, key: keyof DayTargets, v: number | null) => setTargets((x) => ({ ...x, [k]: { ...x[k], [key]: key === 'waterM3' ? v : (v ?? 0) } }));
  const hasEnergy = targets.training.energyJ > 0 && targets.rest.energyJ > 0;
  const signedRate = phase === 'maintain' ? 0 : phase === 'cut' ? -Math.abs(rate ?? result?.rateKgPerWeek ?? 0) : Math.abs(rate ?? result?.rateKgPerWeek ?? 0);
  const problem = !hasEnergy ? 'Set the energy for training days and rest days first' : targets.fasting.energyJ < 0 ? 'Energy on fasting days cannot be below zero' : null;
  const save = useSave(problem, async () => {
    const input = { effectiveFrom: effective, phase, rateKgPerWeek: signedRate, targets, pinned: pinned as never };
    const out = await savePlan(engine, input, replaces);
    if (!out) return;
    if (out.status === 'proposed') {
      // Past the guardrail (X-6): saved as proposed; it takes effect once the user confirms it here.
      const p = ((await engine.query('get_nutrition_plan', { day: effective })).output as CommandOutput<'get_nutrition_plan'>).proposed.find((x) => x.id === out.id);
      const reasons = p ? guardReasons(p, units, hide) : [];
      const yes = await confirmPlan(dialog, reasons, 'Not now keeps it waiting on the food day.');
      if (yes) await quiet(engine, 'confirm_nutrition_plan', { planId: out.id });
    }
    onDone();
  });
  const cell = (k: DayKind, open: boolean, key: keyof DayTargets, label: string) => (
      <CellField key={key} label={label}>
        <NumberCell
          si={key === 'waterM3' ? (targets[k].waterM3 ?? undefined) : targets[k][key] || undefined}
          unit={key === 'energyJ' ? units.energy : key === 'waterM3' ? (units.fluid === 'fl_oz' ? 'fl_oz' : 'ml') : null}
          fraction={key !== 'energyJ' && key !== 'waterM3'}
          hidden={!open}
          locked={false}
          label={`${KIND_LABEL[k]} ${label}`}
          group={`plan-${k}`}
          onCommit={(si) => setDay(k, key, si)}
        />
      </CellField>
  );
  return (
    <View style={{ gap: t.space.xl }}>
      <Section title="Calculator">
        <SelectField label="Phase" value={phase} options={PHASES.filter((p) => !(minor && p.id === 'cut')).map((p) => ({ value: p.id, label: p.label }))} onChange={setPhase} />
        <SelectField
          label="Activity"
          value={activity == null ? null : String(activity)}
          options={TARGETS.activityFactors.map((a) => ({ value: String(a), label: ACTIVITY[a], detail: `×${a}` }))}
          onChange={(a) => setActivity(Number(a) as Activity)}
        />
        {phase !== 'maintain' && !hide ? (
          <CellField label={`Rate a week (${UNITS[resolved.body_mass].symbol}), ${phase === 'cut' ? 'loss' : 'gain'}`}>
            <NumberCell si={rate == null ? (result ? Math.abs(result.rateKgPerWeek) : undefined) : Math.abs(rate)} unit={resolved.body_mass} locked={false} label="Rate a week" onCommit={(si) => setRate(si)} />
          </CellField>
        ) : null}
        <CellField label={`Protein (g per kg, ${TARGETS.proteinRangePerKg[0]}–${TARGETS.proteinRangePerKg[1]})`}>
          <NumberCell si={proteinPerKg ?? undefined} unit={null} fraction locked={false} placeholder={String(phase === 'cut' ? TARGETS.proteinPerKgCut : TARGETS.proteinPerKg)} label="Protein per kg" onCommit={(si) => setProteinPerKg(si)} />
        </CellField>
        {result?.katchMcArdleOffered || method === 'katch_mcardle' ? (
          <SelectField
            label="Formula"
            value={method}
            options={[{ value: 'mifflin_st_jeor' as const, label: 'Mifflin–St Jeor' }, { value: 'katch_mcardle' as const, label: 'Katch–McArdle' }]}
            onChange={setMethod}
          />
        ) : null}
        {needsBasis ? (
          <SelectField
            label="Equations"
            value={null}
            options={[
              { value: 'female', label: 'Female' },
              { value: 'male', label: 'Male' },
            ]}
            onChange={(calcBasis) => void quiet(engine, 'update_lifestyle_settings', { calcBasis: calcBasis as 'female' })}
          />
        ) : null}
        {calc.error ? (
          <GroupRow>
            <Label tone="ink">{whyFailed(calc.error)}</Label>
            {missing?.length ? <Label>{`Missing: ${missing.join(', ')}.`}</Label> : null}
            {missing?.some((m) => m === 'a weigh-in' || m === 'height') ? <GhostButton label="Measure" onPress={() => router.push('/body/measure')} /> : null}
            {missing?.includes('birth date') ? <GhostButton label="Open your account" onPress={() => router.push('/profile/account')} /> : null}
          </GroupRow>
        ) : result ? (
          <GroupRow>
            {hide ? null : result.workings.map((w) => <Label key={w} tone="ink">{w}</Label>)}
            {result.guard.needsConfirmation ? <Label>{`${guardReasons(result, units, hide).join('. ')}`}</Label> : null}
            <GhostButton label="Use these numbers" tone="accent" solid onPress={use} />
          </GroupRow>
        ) : activity != null ? (
          <Skeleton width="100%" height={t.size.skeleton.card} />
        ) : null}
      </Section>
      <FoldGroups
        first="training"
        folds={DAY_KINDS.map((k) => ({
          id: k,
          title: KIND_LABEL[k],
          summary: targets[k].energyJ || targets[k].proteinG ? targetsBrief(targets[k], units, hide) : '',
          render: (open) => (
            <>
              {hide ? null : cell(k, open, 'energyJ', `Energy (${UNITS[units.energy].symbol})`)}
              {cell(k, open, 'proteinG', 'Protein (g)')}
              {cell(k, open, 'carbohydrateG', 'Carbohydrate (g)')}
              {cell(k, open, 'fatG', 'Fat (g)')}
              {cell(k, open, 'fibreG', 'Fibre (g)')}
              {cell(k, open, 'waterM3', `Water (${units.fluid === 'fl_oz' ? 'fl oz' : 'ml'})`)}
            </>
          ),
        }))}
      />
      <View style={{ gap: t.space.sm }}>
        <Heading title="Pinned nutrients" />
        <NutrientGroups units={units} only={NUTRIENT_IDS.filter((id) => id !== 'energy_j')} picked={pinned} onPick={(id) => setPinned((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))} />
      </View>
      <Section title="Starts">
        <ChipWrap>
          <Chip label="Today" active={effective === day} onPress={() => setEffective(day)} />
          <Chip label="Tomorrow" active={effective === addDays(day, 1)} onPress={() => setEffective(addDays(day, 1))} />
        </ChipWrap>
      </Section>
      {hide && !hasEnergy ? <Label>Energy is hidden. Use the calculator to set it.</Label> : null}
      <SaveButton label={replaces ? 'Save changes' : 'Save targets'} save={save} />
      <GhostButton label="Cancel" onPress={onDone} />
      {signedRate && !hide ? <Label>{`About ${energyText(Math.abs(dailyEnergyChangeJ(signedRate)), units.energy, false)} a day ${signedRate < 0 ? 'less' : 'more'} than you burn`}</Label> : null}
    </View>
  );
}

