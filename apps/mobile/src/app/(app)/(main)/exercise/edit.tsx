import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import {
  BODY_SHARES,
  CATEGORIES,
  CUSTOM_METRICS,
  EXERCISE_METRICS_MAX,
  EQUIPMENT,
  MOVEMENT_PATTERNS,
  MUSCLE_TOP_LEVEL_GROUP_IDS,
  columnsFromPick,
  droppedMetrics,
  metric,
  muscleGroup,
  muscleSlugLabel,
  pickFromColumns,
  type BodyShareId,
  type CategoryId,
  type CustomMetricId,
  type EquipmentId,
  type MovementPatternId,
  type MuscleShareSlug,
} from '@swole/shared';
import { useExerciseFill } from '../../../../features/exercises/AssistantSearch';
import { useEmbedOnSave, useMeaningTools } from '../../../../features/exercises/MeaningSearch';
import { useAssistant } from '../../../../features/exercises/useAssistant';
import type { CustomExerciseSuggestion } from '../../../../features/exercises/assistant';
import { useFormFill } from '../../../../features/exercises/useFormFill';
import { SelectField } from '../../../../ui/SelectField';
import { FormGroup, GroupRow } from '../../../../ui/FormGroup';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { Section } from '../../../../ui/Section';
import { Label } from '../../../../ui/Text';
import { guarded } from '../../../../features/diet/actions';
import { useExercise, useExercises } from '../../../../features/exercises/catalog';
import { sameNamed } from '../../../../features/exercises/search';
import { planTargetOf, usePlanTarget } from '../../../../features/workout/planTarget';
import { useTheme } from '../../../../theme/ThemeProvider';
import { useUserScope } from '../../../../user/UserScope';
import { SaveButton, useSave } from '../../../../ui/SaveButton';
import { TextButton } from '../../../../ui/TextButton';
import { CellField } from '../../../../ui/CellField';
import { IconButton } from '../../../../ui/IconButton';
import { MultiSelectField, useChoices, type Choice } from '../../../../ui/MultiSelectField';
import { NumberCell } from '../../../../ui/NumberCell';
import { ProblemText } from '../../../../ui/ProblemText';
import { effortLabel, effortOf, effortProblem, fitEffort, percentsOf, sharesOf, typeEffort, withMuscles, type EffortRow } from '../../../../features/exercises/effort';
import { Field } from '../../../../ui/Field';
import { Screen } from '../../../../ui/Screen';
import { useDialog } from '../../../../ui/dialog/DialogHost';
import { ChangedElsewhere } from '../../../../ui/ChangedElsewhere';
import { useLiveDraft } from '../../../../data/hooks';
import type { FieldMark } from '../../../../data/marks';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLiveMarkView } from '../../../../data/useMarks';
import { AgentEditScope, LiveMark } from '../../../../ui/AgentEdit';

/** Every muscle group, its muscles behind it (one that is a single muscle has none). */
const MUSCLES: Choice<MuscleShareSlug>[] = MUSCLE_TOP_LEVEL_GROUP_IDS.map((id) => {
  const { label, leafIds } = muscleGroup(id);
  return { value: id, label, parts: leafIds.length > 1 ? leafIds.map((slug) => ({ value: slug, label: muscleSlugLabel(slug) })) : undefined };
});
const EQUIPMENT_OPTIONS = EQUIPMENT.map((e) => ({ value: e.id, label: e.label }));
const CATEGORY_OPTIONS = CATEGORIES.map((c) => ({ value: c.id, label: c.label }));
const BODY = BODY_SHARES.map((b) => ({ value: b.id, label: b.id === 'none' ? 'Not lifted' : b.label }));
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

/** The form fields the assistant can fill. */
type FillForm = {
  metrics: CustomMetricId[];
  equipment: EquipmentId[];
  pattern: MovementPatternId;
  /** Null: what is logged decides them (columnsFromPick), until the user or the assistant sets them. */
  categories: CategoryId[] | null;
  muscles: EffortRow[];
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
  if (f.muscles) out.muscles = effortOf(f.muscles.shares);
  return out;
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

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
    const start = x ? pickFromColumns(x) : { metrics: ['load', 'reps'] as CustomMetricId[], body: 'none' as BodyShareId };
    return {
      name: x?.name ?? params.name ?? '',
      metrics: [...start.metrics] as CustomMetricId[],
      body: start.body as BodyShareId,
      sides: (x?.setTypes.includes('left') ? 'one' : 'both') as 'both' | 'one',
      muscles: effortOf(x?.muscles ?? []),
      equipment: x ? [...x.equipment] : ([] as EquipmentId[]),
      pattern: (x?.movementPattern ?? 'other') as MovementPatternId,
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
  const [muscles, setMuscles] = useState<EffortRow[]>(seed.form.muscles);
  const [equipment, setEquipment] = useState<EquipmentId[]>(seed.form.equipment);
  const [pattern, setPattern] = useState<MovementPatternId>(seed.form.pattern);
  const [categories, setCategories] = useState<CategoryId[] | null>(seed.form.categories);
  const [description, setDescription] = useState(seed.form.description);
  const formState = { name, metrics, body, sides, muscles, equipment, pattern, categories, description };
  const dirty = JSON.stringify(formState) !== JSON.stringify(seed.form);
  const reload = () => {
    const next = seedOf();
    setSeed(next);
    const f = next.form;
    setName(f.name);
    setMetrics(f.metrics);
    setBody(f.body);
    setSides(f.sides);
    setMuscles(f.muscles);
    setEquipment(f.equipment);
    setPattern(f.pattern);
    setCategories(f.categories);
    setDescription(f.description);
  };
  const liveId = params.id && own ? own.id : null;
  const live = useLiveDraft(engine, { root: 'exercises', key: liveId ? { id: liveId } : null, base: seed.version, dirty, reload });
  // An agent's work on this exercise: "is editing", then what it changed (held while the form has changes).
  const agent = useLiveMarkView(marks, 'exercises', liveId, dirty);

  const all = useExercises();
  // The assistant's fill for a new exercise from its name (ADR 0027): each field goes in as it
  // arrives, except the ones the user set; Undo puts back what the assistant changed.
  const fill = useExerciseFill(useAssistant(), own ? '' : name, { items: all, ...useMeaningTools() });
  const embedOnSave = useEmbedOnSave();
  const formNow = (): FillForm => ({ metrics, equipment, pattern, categories, muscles });
  const setForm = (v: FillForm) => {
    setMetrics(v.metrics);
    setEquipment(v.equipment);
    setPattern(v.pattern);
    setCategories(v.categories);
    setMuscles(v.muscles);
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
  const muscleError = effortProblem(muscles);
  const percents = percentsOf(muscles);
  const choose = useChoices();
  // From the rows as they are then: a cell can still tell its last number after a row was added or removed.
  const changeMuscles = (next: (rows: EffortRow[]) => EffortRow[]) => {
    touch('muscles');
    setMuscles(next);
  };
  // Each time the pad closes, the cells are drawn anew: they show what the rows hold, not a cleared or too big number.
  const [settled, setSettled] = useState(0);
  const columns = metrics.length ? columnsFromPick({ metrics, body }).metrics : [];
  // Shown at once, not only after Save: a ticked column the body choice can't keep is never lost quietly.
  const droppedError = droppedMetrics({ metrics, body }).length > 0 ? 'Assistance needs the exercise to lift your body weight: pick how much above, or untick it' : null;
  const metricsError = droppedError ?? (columns.length === 0 ? 'Pick at least one thing to log' : columns.length > EXERCISE_METRICS_MAX ? `Pick up to ${EXERCISE_METRICS_MAX} things to log` : null);
  const shownCategories = categories ?? columnsFromPick({ metrics, body }).categories;
  const into = params.replace ? 'Save and replace' : params.add ? 'Save and add' : 'Save';

  const save = useSave(nameError ?? metricsError ?? muscleError, async () => {
    const saved = await library.saveCustom({
      id: own?.id,
      name: name.trim(),
      columns: { metrics, body },
      oneSideAtATime: sides === 'one',
      muscles: sharesOf(muscles),
      equipment,
      description,
      movementPattern: pattern,
      categories: categories ?? undefined,
    }, seed.base);
    // Its own save is not a change made elsewhere.
    setSeed({ form: formState, version: versionOf(saved.id), base: library.own(saved.id) });
    const ex = library.get(saved.id);
    if (ex) embedOnSave(ex);
    if (ex && params.replace) actions.replaceExercise(params.replace, ex);
    else if (ex && params.add) actions.addExercise(ex, params.superset);
    router.back();
  });
  const { tried } = save;

  const remove = async () => {
    if (!own) return;
    const yes = await dialog.confirm({
      title: `Delete ${own.name}?`,
      message: 'It leaves your library. Past workouts keep it in their history.',
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!yes) return;
    if (await guarded(() => library.deleteCustom(own.id).then(() => true))) router.back();
  };

  return (
    <AgentEditScope editing={agent.editing} shown={agent.shown} what="exercise" inset={insets.top} style={{ flex: 1 }}>
      <Screen title={own ? 'Edit exercise' : 'New exercise'} about="Only you see it." footer={<SaveButton label={into} save={save} />}>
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
          <LiveMark field={F.name}>
<FormGroup>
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
            {twin ? <NavRow title={params.replace ? `Use ${twin.name} instead` : params.add ? `Add ${twin.name} instead` : `Open ${twin.name}`} tone="accent" onPress={useTwin} /> : null}
            {filledAny ? (
              <GroupRow>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
                <Label style={{ flex: 1 }}>
                  {!fill ? 'Filled in from the earlier name' : !fill.done ? 'Filling in from the name…' : 'Filled in from the name'}
                  {fill?.fields.muscles && 'muscles' in applied ? `, muscles like ${fill.fields.muscles.from.name}` : ''}
                </Label>
                <TextButton label="Undo" tone="muted" onPress={undoFilled} />
              </View>
              </GroupRow>
            ) : null}
</FormGroup>
          </LiveMark>
          <FormGroup>
            <LiveMark field={F.metrics}>
              <MultiSelectField
                label="You log"
                kicker="Each set"
                options={metricOptions(body, metrics)}
                value={metrics}
                onOpen={() => touch('metrics')}
                onChange={setMetrics}
                error={droppedError ?? (tried ? metricsError : null)}
              />
            </LiveMark>
            <LiveMark field={F.body}>
              <SelectField label="Body weight" about="Whether the move lifts your own body: a push-up lifts part of it, a pull-up all of it." options={BODY} value={body} onChange={setBody} />
            </LiveMark>
            <LiveMark field={F.setTypes}>
              <SelectField label="Sides" options={SIDES} value={sides} onChange={setSides} />
            </LiveMark>
          </FormGroup>
          <LiveMark field={F.muscles}>
            <Section title="Muscles">
              <FormGroup>
                {muscles.map((m, i) => (
                  <CellField key={m.slug} label={effortLabel(m)} active={m.typed !== null}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
                      <View style={{ flex: 1 }}>
                        <NumberCell key={settled} si={percents[i]} unit={null} locked={muscles.length === 1} label={`${effortLabel(m)}, percent of the effort`} order={i} onType={(n) => changeMuscles((rows) => typeEffort(rows, m.slug, n))} onCommit={() => setSettled((n) => n + 1)} />
                      </View>
                      <Label>%</Label>
                      <IconButton glyph="close" size={16} accessibilityLabel={`Remove ${effortLabel(m)}`} onPress={() => changeMuscles((rows) => withMuscles(rows, rows.map((x) => x.slug).filter((x) => x !== m.slug)))} />
                    </View>
                  </CellField>
                ))}
                {muscles.length && muscleError ? <NavRow title="Make it 100%" tone="accent" onPress={() => (changeMuscles(fitEffort), setSettled((n) => n + 1))} /> : null}
                <NavRow
                  title={muscles.length ? 'Add or change muscles' : 'Add muscles'}
                  glyph="plus"
                  tone="accent"
                  // Once the user is choosing, the assistant's answer leaves the muscles alone.
                  onPress={() => (touch('muscles'), void choose({ kicker: 'What it works', title: 'Muscles', options: MUSCLES, value: muscles.map((m) => m.slug), onChange: (v) => setMuscles((rows) => withMuscles(rows, v)) }))}
                />
              </FormGroup>
              <ProblemText text={muscles.length || tried ? muscleError : null} />
            </Section>
          </LiveMark>
          <FormGroup>
            <LiveMark field={F.equipment}>
              <MultiSelectField label="Equipment" kicker="What it needs" options={EQUIPMENT_OPTIONS} value={equipment} onOpen={() => touch('equipment')} onChange={setEquipment} />
            </LiveMark>
            <LiveMark field={F.categories}>
              <MultiSelectField label="Category" kicker="What it is" options={CATEGORY_OPTIONS} value={shownCategories} onOpen={() => touch('categories')} onChange={setCategories} />
            </LiveMark>
            <LiveMark field={F.pattern}>
              <SelectField label="Movement" value={pattern} options={PATTERNS} onChange={(v) => (touch('pattern'), setPattern(v))} />
            </LiveMark>
            <LiveMark field={F.description}>
              <Field label="How to" value={description} onChangeText={setDescription} multiline maxLength={4000} placeholder="Cues, setup" />
            </LiveMark>
          </FormGroup>
          {own ? (
            <NavList>
              <NavRow title="Delete exercise" tone="danger" glyph="trash" onPress={() => void remove()} />
            </NavList>
          ) : null}
        </View>
      </Screen>
    </AgentEditScope>
  );
}
