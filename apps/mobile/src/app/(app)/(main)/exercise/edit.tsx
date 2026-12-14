import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import {
  BODY_SHARES,
  CUSTOM_METRICS,
  EQUIPMENT,
  MOVEMENT_PATTERNS,
  MUSCLE_TOP_LEVEL_GROUP_IDS,
  equipmentLabel,
  movementPatternLabel,
  columnsFromPick,
  isMuscleGroupId,
  isMuscleSlug,
  metric,
  muscleGroup,
  pickFromColumns,
  pickFromShares,
  topLevelGroupIdOf,
  type BodyShareId,
  type CustomMetricId,
  type EquipmentId,
  type MovementPatternId,
  type MuscleAllocation,
  type MuscleGroupId,
} from '@swole/shared';
import { useExerciseFill } from '../../../../features/exercises/AssistantSearch';
import { useMeaningTools } from '../../../../features/exercises/MeaningSearch';
import { useAssistant } from '../../../../features/exercises/useAssistant';
import type { CustomExerciseSuggestion } from '../../../../features/exercises/assistant';
import { SelectField } from '../../../../ui/SelectField';
import { SuggestionChip } from '../../../../ui/SuggestionChip';
import { Label } from '../../../../ui/Text';
import { useExercise, useExercises } from '../../../../features/exercises/catalog';
import { sameNamed } from '../../../../features/exercises/search';
import { planTargetOf, usePlanTarget } from '../../../../features/workout/planTarget';
import { useTheme } from '../../../../theme/ThemeProvider';
import { useUserScope } from '../../../../user/UserScope';
import { GhostButton, PrimaryButton } from '../../../../ui/Button';
import { TextButton } from '../../../../ui/TextButton';
import { ChipChoice, ChipSelect } from '../../../../ui/ChipSelect';
import { Field } from '../../../../ui/Field';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { useDialog } from '../../../../ui/dialog/DialogHost';

const MUSCLES = MUSCLE_TOP_LEVEL_GROUP_IDS.map((id) => ({ value: id, label: muscleGroup(id).label }));
const EQUIPMENT_OPTIONS = EQUIPMENT.map((e) => ({ value: e.id, label: e.label }));
const BODY = BODY_SHARES.map((b) => ({ value: b.id, label: b.label }));
const PATTERNS = MOVEMENT_PATTERNS.map((p) => ({ value: p.id, label: p.label }));
const SIDES = [
  { value: 'both', label: 'Both at once' },
  { value: 'one', label: 'One side at a time' },
] as const;

/** The columns the user can tick. Load reads as added weight when the move lifts the body; assistance only then. */
function metricOptions(body: BodyShareId) {
  const lifted = body !== 'none';
  return CUSTOM_METRICS.filter((m) => m !== 'assistance' || lifted).map((m) => ({
    value: m,
    label: m === 'load' && lifted ? metric('added_load').label : metric(m).label,
  }));
}

/** Same value for a form field (lists compared in order). */
function same<T>(a: T, b: T): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** One line for the assistant's fill: what applying it would set. */
function fillLabel(f: CustomExerciseSuggestion): string {
  return [
    f.equipment.map(equipmentLabel).join(', '),
    f.movementPattern === 'other' ? '' : movementPatternLabel(f.movementPattern),
    f.metrics.map((m) => metric(m).label).join(', '),
    f.muscles ? `muscles like ${f.muscles.from.name}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Muscle slugs (leaves or groups) as the top-level groups the form offers. */
function asGroups(slugs: readonly string[]): MuscleGroupId[] {
  const out = new Set<MuscleGroupId>();
  for (const s of slugs) {
    if ((MUSCLE_TOP_LEVEL_GROUP_IDS as readonly string[]).includes(s)) out.add(s as MuscleGroupId);
    else if (isMuscleSlug(s)) out.add(topLevelGroupIdOf(s));
    else if (isMuscleGroupId(s)) out.add(s);
  }
  return [...out];
}

/**
 * Create or edit one of the user's own exercises. Opened from the picker (`add` / `replace`: the new
 * exercise goes straight into the workout) or from Library > Exercises (just saved).
 */
export default function EditExercise() {
  const t = useTheme();
  const params = useLocalSearchParams<{ id?: string; name?: string; add?: string; replace?: string; target?: string }>();
  const { library } = useUserScope();
  const { actions } = usePlanTarget(planTargetOf(params.target));
  const dialog = useDialog();
  const existing = useExercise(params.id ?? '');
  const own = existing?.custom ? existing : undefined;
  const picked = own ? pickFromShares(own.muscles) : { primary: [], secondary: [] };

  const [name, setName] = useState(own?.name ?? params.name ?? '');
  const start = own ? pickFromColumns(own) : { metrics: ['load', 'reps'] as CustomMetricId[], body: 'none' as BodyShareId };
  const [metrics, setMetrics] = useState<CustomMetricId[]>([...start.metrics]);
  const [body, setBody] = useState<BodyShareId>(start.body);
  const [sides, setSides] = useState<'both' | 'one'>(own?.setTypes.includes('left') ? 'one' : 'both');
  const [primary, setPrimary] = useState<MuscleGroupId[]>(asGroups(picked.primary));
  const [secondary, setSecondary] = useState<MuscleGroupId[]>(asGroups(picked.secondary).filter((g) => !asGroups(picked.primary).includes(g)));
  const [equipment, setEquipment] = useState<EquipmentId[]>(own ? [...own.equipment] : []);
  const [pattern, setPattern] = useState<MovementPatternId>(own?.movementPattern ?? 'other');
  // Exact shares kept while the muscle choice is unchanged: the exercise's own, or the ones the
  // assistant copied from a catalogue exercise. Changing the muscles goes back to the 2:1 split.
  const [exact, setExact] = useState<MuscleAllocation | null>(own ? own.muscles : null);
  const [description, setDescription] = useState(own?.description ?? '');
  const [tried, setTried] = useState(false);

  const all = useExercises();
  // The assistant's fill for a new exercise from its name (ADR 0027): offered, never applied unasked.
  const fill = useExerciseFill(useAssistant(), own ? '' : name, { items: all, ...useMeaningTools() });
  // The name a suggestion was applied or dismissed for: it isn't offered again for that name, even
  // when the assistant answers again (each answer is a new object).
  const nameKey = name.trim().toLowerCase();
  const [settledFor, setSettledFor] = useState<string | null>(null);
  const [undo, setUndo] = useState<(() => void) | null>(null);
  const applyFill = (f: CustomExerciseSuggestion) => {
    const before = { metrics, equipment, pattern, primary, secondary, exact };
    const muscles = f.muscles ? pickFromShares(f.muscles.shares) : null;
    const applied = {
      metrics: [...f.metrics],
      equipment: [...f.equipment],
      pattern: f.movementPattern,
      primary: muscles ? asGroups(muscles.primary) : primary,
      secondary: muscles ? asGroups(muscles.secondary).filter((g) => !asGroups(muscles.primary).includes(g)) : secondary,
      exact: f.muscles ? f.muscles.shares : exact,
    };
    setMetrics(applied.metrics);
    setEquipment(applied.equipment);
    setPattern(applied.pattern);
    if (f.muscles) {
      setPrimary(applied.primary);
      setSecondary(applied.secondary);
      setExact(applied.exact);
    }
    setSettledFor(nameKey);
    // Undo puts back only the fields still as the suggestion left them, so edits made since stay.
    const back = <T,>(cur: T, was: T, then: T) => (same(cur, was) ? then : cur);
    setUndo(() => () => {
      setMetrics((c) => back(c, applied.metrics, before.metrics));
      setEquipment((c) => back(c, applied.equipment, before.equipment));
      setPattern((c) => back(c, applied.pattern, before.pattern));
      setPrimary((c) => back(c, applied.primary, before.primary));
      setSecondary((c) => back(c, applied.secondary, before.secondary));
      setExact((c) => (c === applied.exact ? before.exact : c));
      setUndo(null);
    });
  };
  const offer = fill && settledFor !== nameKey ? fill : null;
  // A second "Sled push" splits its history in two: point at the one that's there before a copy is made.
  const twin = useMemo(() => sameNamed(all, name, own?.id)[0], [all, name, own?.id]);
  const useTwin = () => {
    if (!twin) return;
    if (params.replace) actions.replaceExercise(params.replace, twin);
    else if (params.add) actions.addExercise(twin);
    if (params.replace || params.add) router.back();
    else router.replace({ pathname: '/exercise/[id]', params: { id: twin.id } });
  };
  const nameError = !name.trim() ? 'Give it a name' : null;
  const muscleError = primary.length === 0 ? 'Pick at least one main muscle' : null;
  const columns = metrics.length ? columnsFromPick({ metrics, body }).metrics : [];
  const metricsError = columns.length === 0 ? 'Pick at least one thing to log' : null;
  const bodyHint = BODY_SHARES.find((b) => b.id === body)!.detail;
  const into = params.replace ? 'Save and replace' : params.add ? 'Save and add' : 'Save';

  const save = () => {
    setTried(true);
    if (nameError || muscleError || metricsError) return;
    const saved = library.saveCustom({
      id: own?.id,
      name: name.trim(),
      columns: { metrics, body },
      oneSideAtATime: sides === 'one',
      primary,
      secondary: secondary.filter((g) => !primary.includes(g)),
      equipment,
      description,
      movementPattern: pattern,
      muscles: exact ?? undefined,
    });
    const ex = library.get(saved.id);
    if (ex && params.replace) actions.replaceExercise(params.replace, ex);
    else if (ex && params.add) actions.addExercise(ex);
    router.back();
  };

  const remove = async () => {
    if (!own) return;
    const yes = await dialog.confirm({
      title: `Delete ${own.name}?`,
      message: 'It leaves your library. Past workouts keep it in their history.',
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!yes) return;
    library.deleteCustom(own.id);
    router.back();
  };

  return (
    <Screen footer={<PrimaryButton label={into} onPress={save} />}>
      <PageHeader eyebrow={own ? 'Your exercise' : 'New exercise'} title={own ? 'Edit' : 'Create'} sub="Only you see it." />
      <View style={{ gap: t.space.xl }}>
        <View style={{ gap: t.space.xs }}>
          <Field
            label="Name"
            value={name}
            onChangeText={setName}
            placeholder="e.g. Landmine press"
            maxLength={80}
            error={tried ? nameError : null}
            hint={twin ? `${twin.name} is already in the library` : undefined}
            autoFocus={!own && !name}
          />
          {twin ? (
            <View style={{ alignSelf: 'flex-start' }}>
              <TextButton label={params.replace ? `Use ${twin.name} instead` : params.add ? `Add ${twin.name} instead` : `Open ${twin.name}`} onPress={useTwin} />
            </View>
          ) : null}
          {offer ? (
            <View style={{ gap: t.space.xs, marginTop: t.space.xs }}>
              <Label>Suggested from the name</Label>
              <View style={{ alignSelf: 'flex-start' }}>
                <SuggestionChip label={fillLabel(offer)} onApply={() => applyFill(offer)} onRemove={() => setSettledFor(nameKey)} />
              </View>
            </View>
          ) : undo ? (
            <View style={{ alignSelf: 'flex-start' }}>
              <TextButton label="Undo the suggestion" tone="muted" onPress={undo} />
            </View>
          ) : null}
        </View>
        <ChipChoice
          label="Lifts your body weight"
          hint={`Like ${bodyHint.toLowerCase()}`}
          options={BODY}
          value={body}
          onChange={(b) => {
            setBody(b);
            if (b === 'none') setMetrics((m) => m.filter((x) => x !== 'assistance'));
          }}
        />
        <ChipSelect
          label="What you log"
          options={metricOptions(body)}
          value={metrics}
          onChange={setMetrics}
          hint={columns.length ? `Each set: ${columns.map((c) => metric(c).label).join(' · ')}` : undefined}
          error={tried ? metricsError : null}
        />
        <ChipChoice label="Sides" options={SIDES} value={sides} onChange={setSides} />
        <ChipSelect
          label="Main muscles"
          options={MUSCLES}
          value={primary}
          onChange={(v) => {
            setPrimary(v);
            setSecondary((s) => s.filter((g) => !v.includes(g)));
            setExact(null);
          }}
          error={tried ? muscleError : null}
        />
        <ChipSelect
          label="Also works"
          options={MUSCLES.filter((m) => !primary.includes(m.value))}
          value={secondary}
          onChange={(v) => {
            setSecondary(v);
            setExact(null);
          }}
        />
        <ChipSelect label="Equipment" options={EQUIPMENT_OPTIONS} value={equipment} onChange={setEquipment} />
        <SelectField label="Movement" value={pattern} options={PATTERNS} onChange={setPattern} hint="Helps search find it next to similar exercises." />
        <Field label="How to (optional)" value={description} onChangeText={setDescription} multiline maxLength={4000} placeholder="Cues, setup, anything you want to remember" />
        {own ? <GhostButton label="Delete exercise" tone="danger" glyph="trash" onPress={remove} /> : null}
      </View>
    </Screen>
  );
}
