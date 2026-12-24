import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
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
import { useFormFill } from '../../../../features/exercises/useFormFill';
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
import { ChangedElsewhere } from '../../../../ui/ChangedElsewhere';
import { useLiveDraft } from '../../../../data/hooks';
import type { FieldMark } from '../../../../data/marks';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLiveMarkView } from '../../../../data/useMarks';
import { AgentEditScope, LiveMark } from '../../../../ui/AgentEdit';

const MUSCLES = MUSCLE_TOP_LEVEL_GROUP_IDS.map((id) => ({ value: id, label: muscleGroup(id).label }));
const EQUIPMENT_OPTIONS = EQUIPMENT.map((e) => ({ value: e.id, label: e.label }));
const CATEGORY_OPTIONS = CATEGORIES.map((c) => ({ value: c.id, label: c.label }));
const BODY = BODY_SHARES.map((b) => ({ value: b.id, label: b.label }));
const PATTERNS = MOVEMENT_PATTERNS.map((p) => ({ value: p.id, label: p.label }));
/** Each form field's rows, for the live marks of an agent's change. */
const F = {
  name: { tbl: 'exercises', col: 'name' },
  body: { tbl: 'exercises', col: 'body_fraction' },
  metrics: { tbl: 'exercise_metrics' },
  setTypes: { tbl: 'exercise_set_types' },
  muscles: { tbl: 'exercise_muscles' },
  categories: { tbl: 'exercise_category_links' },
  equipment: { tbl: 'exercise_equipment' },
  pattern: { tbl: 'exercises', col: 'movement_pattern_id' },
  description: { tbl: 'exercises', col: 'description' },
} satisfies Record<string, FieldMark>;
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
  const params = useLocalSearchParams<{ id?: string; name?: string; add?: string; replace?: string; superset?: string; target?: string }>();
  const { library, engine, marks } = useUserScope();
  const insets = useSafeAreaInsets();
  const { actions } = usePlanTarget(planTargetOf(params.target));
  const dialog = useDialog();
  const existing = useExercise(params.id ?? '');
  const ownNow = existing?.custom ? existing : undefined;
  // Deleted elsewhere while open: "keep mine" then Save brings it back under the same id.
  const kept = useRef(ownNow);
  if (ownNow) kept.current = ownNow;
  const own = ownNow ?? (params.id ? kept.current : undefined);

  // Every field, as the stored exercise fills them, with the stored version it was read at: a
  // change made elsewhere while this is open (an agent, another phone) reloads or asks (ADR 0030).
  const formOf = (x: typeof ownNow) => {
    const picked = x ? pickFromShares(x.muscles) : { primary: [], secondary: [] };
    const start = x ? pickFromColumns(x) : { metrics: ['load', 'reps'] as CustomMetricId[], body: 'none' as BodyShareId };
    return {
      name: x?.name ?? params.name ?? '',
      metrics: [...start.metrics] as CustomMetricId[],
      body: start.body as BodyShareId,
      sides: (x?.setTypes.includes('left') ? 'one' : 'both') as 'both' | 'one',
      primary: asGroups(picked.primary),
      secondary: asGroups(picked.secondary).filter((g) => !asGroups(picked.primary).includes(g)),
      equipment: x ? [...x.equipment] : ([] as EquipmentId[]),
      pattern: (x?.movementPattern ?? 'other') as MovementPatternId,
      // Exact shares kept while the muscle choice is unchanged: the exercise's own, or the ones the
      // assistant copied from a catalogue exercise. Changing the muscles goes back to the 2:1 split.
      exact: (x ? x.muscles : null) as MuscleAllocation | null,
      // An own exercise whose categories are still what its columns stand for keeps following them.
      categories: (x && !sameList(x.categories, columnsFromPick(start).categories) ? [...x.categories] : null) as CategoryId[] | null,
      description: x?.description ?? '',
    };
  };
  // The stored root's version, and the stored exercise the form was filled from (what Save diffs against).
  const versionOf = (id: string) => {
    const [row] = engine.read('exercises', { id }, [], 1);
    return row ? String(row.version) : null;
  };
  const seedOf = () => ({ form: formOf(ownNow), version: ownNow ? versionOf(ownNow.id) : null, base: ownNow ? library.own(ownNow.id) : null });
  const [seed, setSeed] = useState(seedOf);
  const [name, setName] = useState(seed.form.name);
  const [metrics, setMetrics] = useState<CustomMetricId[]>(seed.form.metrics);
  const [body, setBody] = useState<BodyShareId>(seed.form.body);
  const [sides, setSides] = useState<'both' | 'one'>(seed.form.sides);
  const [primary, setPrimary] = useState<MuscleGroupId[]>(seed.form.primary);
  const [secondary, setSecondary] = useState<MuscleGroupId[]>(seed.form.secondary);
  const [equipment, setEquipment] = useState<EquipmentId[]>(seed.form.equipment);
  const [pattern, setPattern] = useState<MovementPatternId>(seed.form.pattern);
  const [exact, setExact] = useState<MuscleAllocation | null>(seed.form.exact);
  const [categories, setCategories] = useState<CategoryId[] | null>(seed.form.categories);
  const [description, setDescription] = useState(seed.form.description);
  const formState = { name, metrics, body, sides, primary, secondary, equipment, pattern, exact, categories, description };
  const dirty = JSON.stringify(formState) !== JSON.stringify(seed.form);
  const reload = () => {
    const next = seedOf();
    setSeed(next);
    const f = next.form;
    setName(f.name);
    setMetrics(f.metrics);
    setBody(f.body);
    setSides(f.sides);
    setPrimary(f.primary);
    setSecondary(f.secondary);
    setEquipment(f.equipment);
    setPattern(f.pattern);
    setExact(f.exact);
    setCategories(f.categories);
    setDescription(f.description);
  };
  const liveId = params.id && own ? own.id : null;
  const live = useLiveDraft(engine, { root: 'exercises', key: liveId ? { id: liveId } : null, base: seed.version, dirty, reload });
  // An agent's work on this exercise: "is editing", then what it changed (held while the form has changes).
  const agent = useLiveMarkView(marks, 'exercises', liveId, dirty);
  const [tried, setTried] = useState(false);

  const all = useExercises();
  // The assistant's fill for a new exercise from its name (ADR 0027): each field goes in as it
  // arrives, except the ones the user set; Undo puts back what the assistant changed.
  const fill = useExerciseFill(useAssistant(), own ? '' : name, { items: all, ...useMeaningTools() });
  const embedOnSave = useEmbedOnSave();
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
  const { touch, undo: undoFilled, filledAny, applied } = useFormFill<FillForm>({ fill, enabled: !own, read: formNow, write: setForm, fieldsOf: fillFieldsOf });
  // A second "Sled push" splits its history in two: point at the one that's there before a copy is made.
  const twin = useMemo(() => sameNamed(all, name, own?.id)[0], [all, name, own?.id]);
  const useTwin = () => {
    if (!twin) return;
    if (params.replace) actions.replaceExercise(params.replace, twin);
    else if (params.add) actions.addExercise(twin, params.superset);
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

  // Saving runs a few commands; a second press meanwhile would save a second copy.
  const saving = useRef(false);
  const save = async () => {
    setTried(true);
    if (nameError || muscleError || metricsError || saving.current) return;
    saving.current = true;
    const saved = await library.saveCustom({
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
    }, seed.base).finally(() => (saving.current = false));
    // Its own save is not a change made elsewhere.
    setSeed({ form: formState, version: versionOf(saved.id), base: library.own(saved.id) });
    const ex = library.get(saved.id);
    if (ex) embedOnSave(ex);
    if (ex && params.replace) actions.replaceExercise(params.replace, ex);
    else if (ex && params.add) actions.addExercise(ex, params.superset);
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
    await library.deleteCustom(own.id);
    router.back();
  };

  return (
    <AgentEditScope editing={agent.editing} shown={agent.shown} what="exercise" inset={insets.top} style={{ flex: 1 }}>
      <Screen footer={<PrimaryButton label={into} onPress={save} />}>
        <PageHeader eyebrow={own ? 'Your exercise' : 'New exercise'} title={own ? 'Edit' : 'Create'} sub="Only you see it." />
        <View style={{ gap: t.space.xl }}>
          {live.state.kind === 'changed' || live.state.kind === 'deleted' ? (
            <ChangedElsewhere
              kind={live.state.kind}
              what="exercise"
              by={agent.latestBy}
              onLoad={() => {
                agent.replay();
                reload();
              }}
              onKeep={live.keep}
              onDiscard={() => router.back()}
            />
          ) : null}
          <LiveMark field={F.name} style={{ gap: t.space.xs }}>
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
                  {fill?.fields.muscles && 'muscles' in applied ? `, muscles like ${fill.fields.muscles.from.name}` : ''}
                </Label>
                <View style={{ alignSelf: 'flex-start' }}>
                  <TextButton label="Undo" tone="muted" onPress={undoFilled} />
                </View>
              </View>
            ) : null}
          </LiveMark>
          <LiveMark field={F.body}>
            <ChipChoice
              label="Lifts your body weight"
              hint={`Like ${bodyHint.toLowerCase()}`}
              options={BODY}
              value={body}
              onChange={setBody}
            />
          </LiveMark>
          <LiveMark field={F.metrics}>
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
          </LiveMark>
          <LiveMark field={F.setTypes}>
            <ChipChoice label="Sides" options={SIDES} value={sides} onChange={setSides} />
          </LiveMark>
          <LiveMark field={F.muscles} style={{ gap: t.space.xl }}>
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
          </LiveMark>
          <LiveMark field={F.categories}>
            <ChipSelect
              label="Category"
              options={CATEGORY_OPTIONS}
              value={shownCategories}
              onChange={(v) => (touch('categories'), setCategories(v))}
              hint={categories ? undefined : 'Set from what you log until you change it.'}
            />
          </LiveMark>
          <LiveMark field={F.equipment}>
            <ChipSelect label="Equipment" options={EQUIPMENT_OPTIONS} value={equipment} onChange={(v) => (touch('equipment'), setEquipment(v))} />
          </LiveMark>
          <LiveMark field={F.pattern}>
            <SelectField label="Movement" value={pattern} options={PATTERNS} onChange={(v) => (touch('pattern'), setPattern(v))} hint="Helps search find it next to similar exercises." />
          </LiveMark>
          <LiveMark field={F.description}>
            <Field label="How to (optional)" value={description} onChangeText={setDescription} multiline maxLength={4000} placeholder="Cues, setup, anything you want to remember" />
          </LiveMark>
          {own ? <GhostButton label="Delete exercise" tone="danger" glyph="trash" onPress={remove} /> : null}
        </View>
      </Screen>
    </AgentEditScope>
  );
}
