import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import {
  DAY_KINDS,
  DIET,
  ENERGY,
  NUTRIENTS,
  TARGETS,
  UNITS,
  addDays,
  ageOnDay,
  dailyEnergyChangeJ,
  formatSI,
  type CommandOutput,
  type DayKind,
  type DayTargets,
  type Phase,
  type PlanTargets,
} from '@swole/shared';
import { useQuery } from '../../../../data/query';
import { quiet, savePlan } from '../../../../features/diet/actions';
import { today } from '../../../../features/diet/days';
import { energyText, grams, guardReasons, HIDDEN, rateText, waterText, type DietUnits } from '../../../../features/diet/format';
import { useDietUnits, useHideNumbers, useLifestyleSettings, useNutritionPlans } from '../../../../features/diet/hooks';
import { ProposedPlans } from '../../../../features/diet/ProposedPlans';
import { useProfile } from '../../../../features/profile/data';
import { useTheme } from '../../../../theme/ThemeProvider';
import { Card } from '../../../../ui/Card';
import { GhostButton, PrimaryButton } from '../../../../ui/Button';
import { Chip } from '../../../../ui/Chip';
import { FieldFrame } from '../../../../ui/FieldFrame';
import { NumberCell } from '../../../../ui/NumberCell';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { Skeleton } from '../../../../ui/Skeleton';
import { Body, Kicker, Label } from '../../../../ui/Text';
import { useDialog } from '../../../../ui/dialog/DialogHost';
import { useUserScope } from '../../../../user/UserScope';
import { Heading } from '../../../../ui/Section';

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
    <Screen>
      <PageHeader eyebrow="Food" title="Targets" about="Daily targets for training, rest and fasting days. Swole never changes them by itself." />
      {!plans ? (
        <Skeleton width="100%" height={t.size.skeleton.sheet} />
      ) : shown ? (
        <PlanEditor key={shown.from?.id ?? 'new'} from={shown.from} matchJ={open?.matchJ ?? null} replaces={editing?.id ?? null} units={units} hide={hide} onDone={() => (edit ? router.back() : setOpen(null))} />
      ) : (
        <View style={{ gap: t.space.xl }}>
          <ProposedPlans plans={plans.proposed} units={units} hide={hide} />
          {plans.current ? <PlanCard plan={plans.current} units={units} hide={hide} title="In force" /> : <Body tone="muted">No targets yet. The calculator proposes them from your weight, height, age and activity.</Body>}
          <View style={{ flexDirection: 'row', gap: t.space.sm }}>
            <GhostButton label="Recalculate" tone="accent" solid style={{ flex: 1 }} onPress={() => setOpen({ from: null })} />
            {plans.current ? <GhostButton label="Edit" style={{ flex: 1 }} onPress={() => setOpen({ from: plans.current })} /> : null}
          </View>
          <Expenditure units={units} hide={hide} onMatch={(matchJ) => setOpen({ from: plans.current, matchJ })} />
          {plans.history.length > 1 ? (
            <View style={{ gap: t.space.md }}>
              <Kicker>History</Kicker>
              {plans.history
                .filter((p) => p.id !== plans.current?.id)
                .map((p) => (
                  <PlanCard key={p.id} plan={p} units={units} hide={hide} title={`From ${p.effectiveFrom}`} />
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
      <Kicker>{title}</Kicker>
      <Body weight="700">{`${PHASES.find((p) => p.id === plan.phase)?.label ?? plan.phase} from ${plan.effectiveFrom}${plan.rateKgPerWeek ? ` · ${rateText(plan.rateKgPerWeek, units, hide)}` : ''}`}</Body>
      {DAY_KINDS.map((k) => {
        const d = plan.targets[k]!;
        return <Label key={k} tone="ink">{`${KIND_LABEL[k]}: ${hide ? '' : `${energyText(d.energyJ, units.energy, false)} · `}protein ${grams(d.proteinG)} · carbohydrate ${grams(d.carbohydrateG)} · fat ${grams(d.fatG)} · fibre ${grams(d.fibreG)}${d.waterM3 ? ` · water ${waterText(d.waterM3, units)}` : ''}`}</Label>;
      })}
      {plan.pinned.length ? <Label>{`Pinned: ${plan.pinned.map((id) => NUTRIENTS.find((n) => n.id === id)?.label ?? id).join(', ')}`}</Label> : null}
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
    <View style={{ gap: t.space.xs }}>
      <Kicker>What you spend</Kicker>
      {e.energyJ != null ? (
        <>
          <Body weight="700">{hide ? HIDDEN : `${energyText(e.energyJ, units.energy, false)} a day (${energyText(e.lowJ!, units.energy, false)}–${energyText(e.highJ!, units.energy, false)}, ${ENERGY.expenditureInterval * 100}% range)`}</Body>
          <Label>{`From your weight trend and ${e.completeDays} complete days. It is in terms of your log: if you log less than you eat, it reads lower by the same amount, which is what your targets need.`}</Label>
          <GhostButton label="Update targets to match" onPress={() => onMatch(e.energyJ!)} />
        </>
      ) : (
        <Label>{`Shows once there are ${e.needs!.completeDays} complete days and ${e.needs!.weighInDays} weigh-in days in ${ENERGY.expenditureWindowDays} days (now ${e.completeDays} and ${e.weighInDays}). Tick “everything I ate is logged” on a day to count it.`}</Label>
      )}
      {s.steps ? <Label tone="ink">{`Steps: ${Math.round(s.steps.mean).toLocaleString()} a day on average over the same ${s.steps.windowDays} days (${s.steps.days} with a count).`}</Label> : null}
    </View>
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
  const ok = hasEnergy && targets.fasting.energyJ >= 0;
  const signedRate = phase === 'maintain' ? 0 : phase === 'cut' ? -Math.abs(rate ?? result?.rateKgPerWeek ?? 0) : Math.abs(rate ?? result?.rateKgPerWeek ?? 0);
  const save = async () => {
    if (!ok) return;
    const input = { effectiveFrom: effective, phase, rateKgPerWeek: signedRate, targets, pinned: pinned as never };
    const out = await savePlan(engine, input, replaces);
    if (!out) return;
    if (out.status === 'proposed') {
      // Past the guardrail (X-6): saved as proposed; it takes effect once the user confirms it here.
      const p = ((await engine.query('get_nutrition_plan', { day: effective })).output as CommandOutput<'get_nutrition_plan'>).proposed.find((x) => x.id === out.id);
      const reasons = p ? guardReasons(p, units, hide) : [];
      const yes = await dialog.confirm({
        title: 'Confirm this plan?',
        message: `${reasons.join('. ')}. Plans like this are best followed with care; you can change it at any time. Not now keeps it waiting on the food day.`,
        confirmLabel: 'Confirm plan',
        cancelLabel: 'Not now',
      });
      if (yes) await quiet(engine, 'confirm_nutrition_plan', { planId: out.id });
    }
    onDone();
  };
  const cell = (k: DayKind, key: keyof DayTargets, label: string) => (
    <View key={key} style={{ flexBasis: t.size.columns.two, flexGrow: 1 }}>
      <FieldFrame label={label}>
        <NumberCell
          si={key === 'waterM3' ? (targets[k].waterM3 ?? undefined) : targets[k][key] || undefined}
          unit={key === 'energyJ' ? units.energy : key === 'waterM3' ? (units.fluid === 'fl_oz' ? 'fl_oz' : 'ml') : null}
          fraction={key !== 'energyJ' && key !== 'waterM3'}
          locked={false}
          label={`${KIND_LABEL[k]} ${label}`}
          group={`plan-${k}`}
          onCommit={(si) => setDay(k, key, si)}
        />
      </FieldFrame>
    </View>
  );
  return (
    <View style={{ gap: t.space.xl }}>
      <View style={{ gap: t.space.md }}>
        <Kicker>Calculator</Kicker>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }} accessibilityLabel="Phase">
          {PHASES.filter((p) => !(minor && p.id === 'cut')).map((p) => (
            <Chip key={p.id} label={p.label} active={phase === p.id} onPress={() => setPhase(p.id)} />
          ))}
        </View>
        {minor ? <Label>Under 18 there is no cut and no deficit: maintain and gain, with the focus on protein and nutrient quality.</Label> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }} accessibilityLabel="Activity">
          {TARGETS.activityFactors.map((a) => (
            <Chip key={a} label={`${ACTIVITY[a]} ×${a}`} active={activity === a} onPress={() => setActivity(a)} />
          ))}
        </View>
        {activity == null ? <Label>Pick how active you are on a usual day: the calculator multiplies your resting energy by it.</Label> : null}
        {phase !== 'maintain' && hide ? (
          <Label>{`Rate: ${phase === 'cut' ? 'losing' : 'gaining'} weight at the proposed rate (the figure is hidden by Hide numbers).`}</Label>
        ) : phase !== 'maintain' ? (
          <FieldFrame label={`Rate a week (${UNITS[resolved.body_mass].symbol}), ${phase === 'cut' ? 'loss' : 'gain'}`}>
            <NumberCell si={rate == null ? (result ? Math.abs(result.rateKgPerWeek) : undefined) : Math.abs(rate)} unit={resolved.body_mass} locked={false} label="Rate a week" onCommit={(si) => setRate(si)} />
          </FieldFrame>
        ) : null}
        <FieldFrame label={`Protein (g per kg, ${TARGETS.proteinRangePerKg[0]}–${TARGETS.proteinRangePerKg[1]})`}>
          <NumberCell si={proteinPerKg ?? undefined} unit={null} fraction locked={false} placeholder={String(phase === 'cut' ? TARGETS.proteinPerKgCut : TARGETS.proteinPerKg)} label="Protein per kg" onCommit={(si) => setProteinPerKg(si)} />
        </FieldFrame>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
          <Chip label="Mifflin–St Jeor" active={method === 'mifflin_st_jeor'} onPress={() => setMethod('mifflin_st_jeor')} />
          {result?.katchMcArdleOffered || method === 'katch_mcardle' ? <Chip label="Katch–McArdle" active={method === 'katch_mcardle'} onPress={() => setMethod('katch_mcardle')} /> : null}
        </View>
        {needsBasis ? (
          <View style={{ gap: t.space.sm }}>
            <Label>The formulas differ by sex. Pick the equations to calculate with; it shows wherever it is used.</Label>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
              <Chip label="Female equations" onPress={() => void quiet(engine, 'update_lifestyle_settings', { calcBasis: 'female' })} />
              <Chip label="Male equations" onPress={() => void quiet(engine, 'update_lifestyle_settings', { calcBasis: 'male' })} />
            </View>
          </View>
        ) : null}
        {calc.error ? (
          <View style={{ gap: t.space.xs }}>
            <Label tone="ink">{calc.error.message}</Label>
            {missing?.length ? <Label>{`Missing: ${missing.join(', ')}.`}</Label> : null}
            {missing?.some((m) => m === 'a weigh-in' || m === 'height') ? <GhostButton label="Measure" onPress={() => router.push('/body/measure')} /> : null}
            {missing?.includes('birth date') ? <GhostButton label="Open your account" onPress={() => router.push('/profile/account')} /> : null}
          </View>
        ) : result ? (
          <View style={{ gap: t.space.xs }}>
            {hide ? <Label>Energy figures are hidden (Hide numbers). The protein, carbohydrate and fat it proposes are filled in below.</Label> : result.workings.map((w) => <Label key={w} tone="ink">{w}</Label>)}
            {result.guard.needsConfirmation ? <Label>{`${guardReasons(result, units, hide).join('. ')}. It asks you to confirm before it takes effect.`}</Label> : null}
            <GhostButton label="Use these numbers" tone="accent" solid onPress={use} />
          </View>
        ) : activity != null ? (
          <Skeleton width="100%" height={t.size.skeleton.card} />
        ) : null}
      </View>
      {DAY_KINDS.map((k) => (
        <View key={k} style={{ gap: t.space.sm }}>
          <Heading title={KIND_LABEL[k]} about={k === 'fasting' ? 'Fasting days use their own numbers; the calculator starts them from the rest day.' : undefined} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.md }}>
            {hide ? null : cell(k, 'energyJ', `Energy (${UNITS[units.energy].symbol})`)}
            {cell(k, 'proteinG', 'Protein (g)')}
            {cell(k, 'carbohydrateG', 'Carbohydrate (g)')}
            {cell(k, 'fatG', 'Fat (g)')}
            {cell(k, 'fibreG', 'Fibre (g)')}
            {cell(k, 'waterM3', `Water (${units.fluid === 'fl_oz' ? 'fl oz' : 'ml'})`)}
          </View>
        </View>
      ))}
      <View style={{ gap: t.space.sm }}>
        <Heading title="Pinned nutrients" about="Shown first on every day. Your diet type proposes them." />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
          {NUTRIENTS.filter((n) => n.id !== 'energy_j').map((n) => (
            <Chip key={n.id} label={n.label} active={pinned.includes(n.id)} onPress={() => setPinned((p) => (p.includes(n.id) ? p.filter((x) => x !== n.id) : [...p, n.id]))} />
          ))}
        </View>
      </View>
      <View style={{ gap: t.space.sm }}>
        <Heading title="From" about="Past days keep the targets they had." />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
          <Chip label="Today" active={effective === day} onPress={() => setEffective(day)} />
          <Chip label="Tomorrow" active={effective === addDays(day, 1)} onPress={() => setEffective(addDays(day, 1))} />
        </View>
      </View>
      {hide && !hasEnergy ? <Label>Energy is hidden (Hide numbers), so it can't be typed here: fill it with “Use these numbers” in the calculator, then save.</Label> : null}
      <PrimaryButton label={replaces ? 'Save changes' : 'Save targets'} disabled={!ok} onPress={() => void save()} />
      <GhostButton label="Cancel" onPress={onDone} />
      {signedRate && !hide ? <Label>{`Energy change for ${formatSI(resolved.body_mass, Math.abs(signedRate))} a week: ${energyText(Math.abs(dailyEnergyChangeJ(signedRate)), units.energy, false)} a day (${energyText(ENERGY.perKgJ, units.energy, false)} per ${UNITS.kg.symbol}, an approximation).`}</Label> : null}
    </View>
  );
}

