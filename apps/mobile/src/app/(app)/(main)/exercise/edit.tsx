import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import {
  BODY_SHARES,
  CUSTOM_METRICS,
  EQUIPMENT,
  MUSCLE_TOP_LEVEL_GROUP_IDS,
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
  type MuscleGroupId,
} from '@swole/shared';
import { useExercise } from '../../../../features/exercises/catalog';
import { useWorkoutActions } from '../../../../features/workout/hooks';
import { useTheme } from '../../../../theme/ThemeProvider';
import { useUserScope } from '../../../../user/UserScope';
import { GhostButton, PrimaryButton } from '../../../../ui/Button';
import { ChipChoice, ChipSelect } from '../../../../ui/ChipSelect';
import { Field } from '../../../../ui/Field';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { useDialog } from '../../../../ui/dialog/DialogHost';

const MUSCLES = MUSCLE_TOP_LEVEL_GROUP_IDS.map((id) => ({ value: id, label: muscleGroup(id).label }));
const EQUIPMENT_OPTIONS = EQUIPMENT.map((e) => ({ value: e.id, label: e.label }));
const BODY = BODY_SHARES.map((b) => ({ value: b.id, label: b.label }));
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
  const params = useLocalSearchParams<{ id?: string; name?: string; add?: string; replace?: string }>();
  const { library } = useUserScope();
  const actions = useWorkoutActions();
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
  const [description, setDescription] = useState(own?.description ?? '');
  const [tried, setTried] = useState(false);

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
        <Field label="Name" value={name} onChangeText={setName} placeholder="e.g. Landmine press" maxLength={80} error={tried ? nameError : null} autoFocus={!own && !name} />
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
          }}
          error={tried ? muscleError : null}
        />
        <ChipSelect label="Also works" options={MUSCLES.filter((m) => !primary.includes(m.value))} value={secondary} onChange={setSecondary} />
        <ChipSelect label="Equipment" options={EQUIPMENT_OPTIONS} value={equipment} onChange={setEquipment} />
        <Field label="How to (optional)" value={description} onChangeText={setDescription} multiline maxLength={4000} placeholder="Cues, setup, anything you want to remember" />
        {own ? <GhostButton label="Delete exercise" tone="danger" glyph="trash" onPress={remove} /> : null}
      </View>
    </Screen>
  );
}
