import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import {
  BODY_SHARES,
  CATEGORIES,
  CUSTOM_METRICS,
  EQUIPMENT,
  MOVEMENT_PATTERNS,
  MUSCLE_TOP_LEVEL_GROUP_IDS,
  equipmentLabel,
  movementPatternLabel,
  columnsFromPick,
  droppedMetrics,
  isMuscleGroupId,
  isMuscleSlug,
  metric,
  muscleGroup,
  pickFromColumns,
  pickFromShares,
  topLevelGroupIdOf,
  type BodyShareId,
  type CategoryId,
  type CustomMetricId,
  type EquipmentId,
  type MovementPatternId,
  type MuscleAllocation,
  type MuscleGroupId,
} from '@swole/shared';
import { useExerciseFill } from '../../../../features/exercises/AssistantSearch';
import { useEmbedOnSave, useMeaningTools } from '../../../../features/exercises/MeaningSearch';
import { useAssistant } from '../../../../features/exercises/useAssistant';
import type { CustomExerciseSuggestion } from '../../../../features/exercises/assistant';
import { NO_FILL, fillFields, undoFill, type FormFill } from '../../../../features/exercises/formFill';
import { SelectField } from '../../../../ui/SelectField';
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
const CATEGORY_OPTIONS = CATEGORIES.map((c) => ({ value: c.id, label: c.label }));
const BODY = BODY_SHARES.map((b) => ({ value: b.id, label: b.label }));
const PATTERNS = MOVEMENT_PATTERNS.map((p) => ({ value: p.id, label: p.label }));
const SIDES = [
  { value: 'both', label: 'Both at once' },
  { value: 'one', label: 'One side at a time' },
] as const;

/**
 * The columns the user can tick. Load reads as added weight when the move lifts the body;
 * assistance is offered only then, but stays shown while ticked (say, filled from the name) so
 * the form can ask for a body-weight choice instead of losing it.
 */
function metricOptions(body: BodyShareId, ticked: readonly CustomMetricId[]) {
  const lifted = body !== 'none';
  return CUSTOM_METRICS.filter((m) => m !== 'assistance' || lifted || ticked.includes(m)).map((m) => ({
    value: m,
    label: m === 'load' && lifted ? metric('added_load').label : metric(m).label,
  }));
}

type FillKey = 'metrics' | 'equipment' | 'pattern' | 'muscles' | 'categories';
/** The form fields the assistant can fill; muscles go together (main, also works, exact shares). */
type FillForm = {
  metrics: CustomMetricId[];
  equipment: EquipmentId[];
  pattern: MovementPatternId;
  /** Null: what is logged decides them (columnsFromPick), until the user or the assistant sets them. */
  categories: CategoryId[] | null;
  muscles: { primary: MuscleGroupId[]; secondary: MuscleGroupId[]; exact: MuscleAllocation | null };
};

/**
 * The assistant's fields as form values. What to log goes in whole: "assistance" shows once a
 * body-weight choice offers it, and saving keeps only what the choice allows (columnsFromPick).
 */
function fillFieldsOf(f: Partial<CustomExerciseSuggestion>): Partial<FillForm> {
  const out: Partial<FillForm> = {};
  if (f.equipment) out.equipment = [...f.equipment];
  if (f.movementPattern) out.pattern = f.movementPattern;
  if (f.metrics) out.metrics = [...f.metrics];
  if (f.categories) out.categories = [...f.categories];
  if (f.muscles) {
    const pick = pickFromShares(f.muscles.shares);
    const primary = asGroups(pick.primary);
    out.muscles = { primary, secondary: asGroups(pick.secondary).filter((g) => !primary.includes(g)), exact: f.muscles.shares };
  }
  return out;
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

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
  // An own exercise whose categories are still what its columns stand for keeps following them.
  const [categories, setCategories] = useState<CategoryId[] | null>(() =>
    own && !sameList(own.categories, columnsFromPick(start).categories) ? [...own.categories] : null,
  );
  const [description, setDescription] = useState(own?.description ?? '');
  const [tried, setTried] = useState(false);

  const all = useExercises();
  // The assistant's fill for a new exercise from its name (ADR 0027): each field goes in as it
  // arrives, except the ones the user set; Undo puts back what the assistant changed.
  const fill = useExerciseFill(useAssistant(), own ? '' : name, { items: all, ...useMeaningTools() });
  const embedOnSave = useEmbedOnSave();
  const [touched, setTouched] = useState<ReadonlySet<FillKey>>(new Set());
  const touch = (k: FillKey) => setTouched((t) => (t.has(k) ? t : new Set([...t, k])));
  const [filled, setFilled] = useState<FormFill<FillForm>>(NO_FILL);
  // After Undo, the name those fields came from isn't filled again (a new name is). Lowercased.
  const [undoneFor, setUndoneFor] = useState<string | null>(null);
  // The name (lowercased) the fields in `filled` came from: a new name's answer replaces them.
  const [filledFor, setFilledFor] = useState<string | null>(null);
  const formNow = (): FillForm => ({ metrics, equipment, pattern, categories, muscles: { primary, secondary, exact } });
  const setForm = (v: FillForm) => {
    setMetrics(v.metrics);
    setEquipment(v.equipment);
    setPattern(v.pattern);
    setCategories(v.categories);
    setPrimary(v.muscles.primary);
    setSecondary(v.muscles.secondary);
    setExact(v.muscles.exact);
  };
  useEffect(() => {
    const forName = fill?.name.toLowerCase();
    if (!fill || own || undoneFor === forName) return;
    const fresh = filledFor === forName;
    if (fill.failed) {
      // Design: an answer that fails its check is ignored and the screen stays as it was, so
      // whatever of this answer streamed in comes back out (fields the user changed since stay).
      // An earlier name's fields aren't this answer's: they stay until a good answer replaces them.
      if (fresh) {
        setForm(undoFill(formNow(), filled));
        setFilled(NO_FILL);
        setFilledFor(null);
      }
      return;
    }
    const start = fresh ? formNow() : undoFill(formNow(), filled);
    const r = fillFields(start, touched, fillFieldsOf(fill.fields), fresh ? filled : NO_FILL);
    setForm(r.form);
    setFilled(r.fill);
    setFilledFor(forName ?? null);
    // Runs on each new part of the answer; the form values it reads are this render's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fill]);
  const undoFilled = () => {
    setForm(undoFill(formNow(), filled));
    setFilled(NO_FILL);
    // Undo is for the name these fields came from (maybe an earlier one), so a new name still fills.
    setUndoneFor(filledFor);
    setFilledFor(null);
  };
  const filledAny = Object.keys(filled.applied).length > 0;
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
  // Shown at once, not only after Save: a ticked column the body choice can't keep is never lost quietly.
  const droppedError = droppedMetrics({ metrics, body }).length > 0 ? 'Assistance needs the exercise to lift your body weight: pick how much above, or untick it' : null;
  const metricsError = droppedError ?? (columns.length === 0 ? 'Pick at least one thing to log' : null);
  const shownCategories = categories ?? columnsFromPick({ metrics, body }).categories;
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
      categories: categories ?? undefined,
    });
    const ex = library.get(saved.id);
    if (ex) embedOnSave(ex);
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
          {filledAny ? (
            <View style={{ gap: t.space.xs, marginTop: t.space.xs }}>
              <Label>
                {!fill ? 'Filled in from the earlier name' : !fill.done ? 'Filling in from the name…' : 'Filled in from the name'}
                {fill?.fields.muscles && 'muscles' in filled.applied ? `, muscles like ${fill.fields.muscles.from.name}` : ''}
              </Label>
              <View style={{ alignSelf: 'flex-start' }}>
                <TextButton label="Undo" tone="muted" onPress={undoFilled} />
              </View>
            </View>
          ) : null}
        </View>
        <ChipChoice
          label="Lifts your body weight"
          hint={`Like ${bodyHint.toLowerCase()}`}
          options={BODY}
          value={body}
          onChange={setBody}
        />
        <ChipSelect
          label="What you log"
          options={metricOptions(body, metrics)}
          value={metrics}
          onChange={(v) => {
            touch('metrics');
            setMetrics(v);
          }}
          hint={columns.length ? `Each set: ${columns.map((c) => metric(c).label).join(' · ')}` : undefined}
          error={droppedError ?? (tried ? metricsError : null)}
        />
        <ChipChoice label="Sides" options={SIDES} value={sides} onChange={setSides} />
        <ChipSelect
          label="Main muscles"
          options={MUSCLES}
          value={primary}
          onChange={(v) => {
            touch('muscles');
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
            touch('muscles');
            setSecondary(v);
            setExact(null);
          }}
        />
        <ChipSelect
          label="Category"
          options={CATEGORY_OPTIONS}
          value={shownCategories}
          onChange={(v) => (touch('categories'), setCategories(v))}
          hint={categories ? undefined : 'Set from what you log until you change it.'}
        />
        <ChipSelect label="Equipment" options={EQUIPMENT_OPTIONS} value={equipment} onChange={(v) => (touch('equipment'), setEquipment(v))} />
        <SelectField label="Movement" value={pattern} options={PATTERNS} onChange={(v) => (touch('pattern'), setPattern(v))} hint="Helps search find it next to similar exercises." />
        <Field label="How to (optional)" value={description} onChangeText={setDescription} multiline maxLength={4000} placeholder="Cues, setup, anything you want to remember" />
        {own ? <GhostButton label="Delete exercise" tone="danger" glyph="trash" onPress={remove} /> : null}
      </View>
    </Screen>
  );
}
