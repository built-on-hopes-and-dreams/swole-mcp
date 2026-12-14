import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import {
  CUSTOM_EXERCISE_KINDS,
  EQUIPMENT,
  MUSCLE_TOP_LEVEL_GROUP_IDS,
  customKindOf,
  isMuscleGroupId,
  isMuscleSlug,
  muscleGroup,
  pickFromShares,
  topLevelGroupIdOf,
  type CustomExerciseKindId,
  type EquipmentId,
  type MuscleGroupId,
} from '@swole/shared';
import { useExercise } from '../../../../features/exercises/catalog';
import { useWorkoutActions } from '../../../../features/workout/hooks';
import { useTheme } from '../../../../theme/ThemeProvider';
import { useUserScope } from '../../../../user/UserScope';
import { GhostButton, PrimaryButton } from '../../../../ui/Button';
import { ChipSelect } from '../../../../ui/ChipSelect';
import { ChoiceGroup } from '../../../../ui/ChoiceGroup';
import { Field } from '../../../../ui/Field';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { useDialog } from '../../../../ui/dialog/DialogHost';

const MUSCLES = MUSCLE_TOP_LEVEL_GROUP_IDS.map((id) => ({ value: id, label: muscleGroup(id).label }));
const EQUIPMENT_OPTIONS = EQUIPMENT.map((e) => ({ value: e.id, label: e.label }));
const KINDS = CUSTOM_EXERCISE_KINDS.map((k) => ({ value: k.id, label: k.label }));
const SIDES = [
  { value: 'both', label: 'Both sides at once' },
  { value: 'one', label: 'One side at a time', detail: 'Sets can be marked left or right' },
] as const;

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
  const [kind, setKind] = useState<CustomExerciseKindId>((own && customKindOf(own)) ?? 'weight-reps');
  const [sides, setSides] = useState<'both' | 'one'>(own?.setTypes.includes('left') ? 'one' : 'both');
  const [primary, setPrimary] = useState<MuscleGroupId[]>(asGroups(picked.primary));
  const [secondary, setSecondary] = useState<MuscleGroupId[]>(asGroups(picked.secondary).filter((g) => !asGroups(picked.primary).includes(g)));
  const [equipment, setEquipment] = useState<EquipmentId[]>(own ? [...own.equipment] : []);
  const [description, setDescription] = useState(own?.description ?? '');
  const [tried, setTried] = useState(false);

  const nameError = !name.trim() ? 'Give it a name' : null;
  const muscleError = primary.length === 0 ? 'Pick at least one main muscle' : null;
  const into = params.replace ? 'Save and replace' : params.add ? 'Save and add' : 'Save';

  const save = () => {
    setTried(true);
    if (nameError || muscleError) return;
    const saved = library.saveCustom({
      id: own?.id,
      name: name.trim(),
      kind,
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
        <ChoiceGroup label="What you log" value={kind} choices={KINDS} onChange={setKind} />
        <ChoiceGroup label="Sides" value={sides} choices={SIDES} onChange={setSides} />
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
