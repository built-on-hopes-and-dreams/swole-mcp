import { useMemo, useRef, useState, type ReactNode } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PROGRESSION_SETS_MAX, UNITS, WORKING_SET_TYPES, loadMetricOf, metric, offeredSetTypes, progressionStepName, setLabels, setType, usableUnits, type ClimbMetric, type Progression, type ProgressionSet, type SetTypeId, type UnitId } from '@swole/shared';
import { useLiveDraft } from '../../../../data/hooks';
import { useLiveMarkView } from '../../../../data/useMarks';
import { guarded } from '../../../../features/diet/actions';
import { useExercise, useExercisePref } from '../../../../features/exercises/catalog';
import type { LibraryExercise } from '../../../../features/exercises/library';
import { REQUIRED, climbNoun, climbsOf, firstForm, formOf, previewRule, restyled, ruleOf, stylesOf, typeAbout, typeMoves, typeName, type ProgressionStyle, type RuleForm } from '../../../../features/exercises/progression';
import { useProfile } from '../../../../features/profile/data';
import { REST_MAX_SEC, DEFAULT_REST_SEC, columnLabel, formatRestClock, setValuesLine, unitFor } from '../../../../features/workout/format';
import { finishedRev } from '../../../../features/workout/read';
import { useTheme } from '../../../../theme/ThemeProvider';
import { AgentEditScope } from '../../../../ui/AgentEdit';
import { PrimaryButton } from '../../../../ui/Button';
import { ChangedElsewhere } from '../../../../ui/ChangedElsewhere';
import { Checkbox } from '../../../../ui/Checkbox';
import { DurationCell } from '../../../../ui/duration/DurationCell';
import { IconButton } from '../../../../ui/IconButton';
import { InfoButton } from '../../../../ui/InfoButton';
import { MarkSelect } from '../../../../ui/MarkSelect';
import { NumberCell } from '../../../../ui/NumberCell';
import { PageNote } from '../../../../ui/PageNote';
import { Screen } from '../../../../ui/Screen';
import { SelectField } from '../../../../ui/SelectField';
import { SettingRow, ValueCell } from '../../../../ui/SettingRow';
import { setTypeMark } from '../../../../ui/SetMark';
import { CELL_H } from '../../../../ui/cellSize';
import { FormGroup, GroupRow } from '../../../../ui/FormGroup';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { Card, CardTitle } from '../../../../ui/Card';
import { Body, Label } from '../../../../ui/Text';
import { useDialog } from '../../../../ui/dialog/DialogHost';
import { useUserScope } from '../../../../user/UserScope';

/**
 * An exercise's progression rule (ADR 0069): how its targets move on from what was done last time, wherever
 * it stands. Every change of the form shows, at the top, the very sets the next workout would start with.
 * The screen only names things; what they mean is behind the info buttons.
 */
export default function ProgressionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { units } = useProfile();
  const ex = useExercise(id);
  const pref = useExercisePref(id);
  const e = useMemo(() => ex && { ...ex, setTypes: offeredSetTypes(ex) }, [ex]);
  if (!e || climbsOf(e).length === 0)
    return (
      <Screen title="Progression">
        <PageNote>{ex?.name ?? 'Unknown exercise'}</PageNote>
        <Body tone="muted">Not available for this exercise.</Body>
      </Screen>
    );
  const display = usableUnits(pref?.units ?? {}, e.metrics) as Partial<Record<string, UnitId>>;
  return <Editor key={id} ex={e} saved={pref?.progression ?? null} display={display} first={firstForm(e, units, display)!} />;
}

const isWorking = (id: SetTypeId) => (WORKING_SET_TYPES as readonly SetTypeId[]).includes(id);

function Editor({ ex, saved, display, first }: { ex: LibraryExercise; saved: Progression | null; display: Partial<Record<string, UnitId>>; first: RuleForm }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const dialog = useDialog();
  const { units } = useProfile();
  const { engine, marks, library } = useUserScope();
  const read = () => {
    const [row] = engine.read('exercise_preferences', { exercise_id: ex.id }, [], 1);
    const rule = library.prefs().get(ex.id)?.progression ?? null;
    return { form: rule ? formOf(rule) : first, version: row ? String(row.version) : null };
  };
  const [seed, setSeed] = useState(read);
  const [f, setForm] = useState(seed.form);
  const [tried, setTried] = useState(false);
  const set = (patch: Partial<RuleForm>) => setForm((cur) => ({ ...cur, ...patch }));
  const reload = () => {
    const next = read();
    setSeed(next);
    setForm(next.form);
  };
  const dirty = JSON.stringify(f) !== JSON.stringify(seed.form);
  const live = useLiveDraft(engine, { root: 'exercise_preferences', key: seed.version ? { exercise_id: ex.id } : null, base: seed.version, dirty, reload });
  const agent = useLiveMarkView(marks, 'exercise_preferences', ex.id, dirty);

  const load = loadMetricOf(ex.metrics);
  const climbs = climbsOf(ex);
  const { rule, errors } = useMemo(() => ruleOf(f, ex), [f, ex]);
  const wrong = (field: string) => (tried ? (errors?.[field] ?? null) : null);
  const loadUnit = load ? unitFor(load, { display }, units) : null;
  const help = load === 'assistance';

  const saving = useRef(false);
  const save = async () => {
    setTried(true);
    if (!rule || saving.current) return;
    saving.current = true;
    const done = await guarded(() => engine.run('set_exercise_preference', { exerciseId: ex.id, progression: rule }));
    saving.current = false;
    if (done) router.back();
  };
  const remove = async () => {
    const yes = await dialog.confirm({ title: 'Remove progression?', message: `${ex.name} goes back to its template targets.`, confirmLabel: 'Remove', tone: 'danger' });
    if (yes && (await guarded(() => engine.run('set_exercise_preference', { exerciseId: ex.id, progression: null })))) router.back();
  };

  const range = f.style === 'double' || f.style === 'capped';
  const loads = f.style === 'double' || f.style === 'linear';
  const what = metric(f.climb).label;
  const unit = unitFor(f.climb, { display }, units);
  /** The unit beside a name; a clock says itself, a count needs none. */
  const named = (name: string, u: UnitId | null) => (u === null || u === 'clock' ? name : `${name} (${UNITS[u].symbol})`);
  const climbCell = (label: string, field: 'from' | 'to' | 'step', order: number) => (
    <Cell label={label} value={f[field]} unit={unit} order={order} onChange={(v) => set({ [field]: v })} />
  );

  return (
    <AgentEditScope editing={agent.editing} shown={agent.shown} what="exercise" inset={insets.top} style={{ flex: 1 }}>
      <Screen title="Progression" footer={<PrimaryButton label="Save" onPress={() => void save()} />}>
        <PageNote>{ex.name}</PageNote>
        <View style={{ gap: t.space.lg }}>
          {live.state.kind === 'changed' || live.state.kind === 'deleted' ? (
            <ChangedElsewhere
              kind={live.state.kind}
              what="exercise’s settings"
              by={agent.latestBy}
              onLoad={() => {
                agent.replay();
                reload();
              }}
              onKeep={live.keep}
              onDiscard={() => router.back()}
            />
          ) : null}
          <NextSession ex={ex} rule={rule} problem={Object.values(errors ?? {}).find((e) => e !== REQUIRED) ?? null} display={display} />

          <FormGroup>
          <SelectField<ProgressionStyle>
            label="Progression type"
            options={stylesOf(ex).map((s) => ({ value: s, label: typeName(s, f.climb), sub: typeMoves(s, f.climb, ex) }))}
            value={f.style}
            onChange={(style) => setForm(restyled(f, style, ex, units, display))}
            right={
              <InfoButton
                title="Progression type"
                about={[{ text: 'Sets the targets from your last session, in every workout and template.' }, ...stylesOf(ex).map((s) => ({ name: typeName(s, f.climb), text: typeAbout(s, f.climb, ex), on: s === f.style }))]}
              />
            }
          />
          {climbs.length > 1 ? (
            <SelectField<ClimbMetric>
              label="Metric"
              options={climbs.map((m) => ({ value: m, label: metric(m).label }))}
              value={f.climb}
              // Another column: its numbers mean nothing here, so its own usual ones come in.
              onChange={(climb) => setForm({ ...restyled({ ...f, climb, from: null, to: null, step: null }, f.style, ex, units, display), sets: f.sets.map((s) => ({ ...s, climb: null })) })}
            />
          ) : null}
          </FormGroup>

          <FormGroup>
            {range ? (
              <SettingRow label={named(`${climbNoun(f.climb)} range`, unit)} error={wrong('from') ?? wrong('to')}>
                {climbCell(`${climbNoun(f.climb)} range, min`, 'from', 0)}
                <Label>–</Label>
                {climbCell(`${climbNoun(f.climb)} range, max`, 'to', 1)}
              </SettingRow>
            ) : (
              <SettingRow label={named(`${f.style === 'linear' ? 'Target' : 'Starting'} ${what.toLowerCase()}`, unit)} error={wrong('from')}>
                {climbCell(`${f.style === 'linear' ? 'Target' : 'Starting'} ${what.toLowerCase()}`, 'from', 0)}
              </SettingRow>
            )}
            {f.style !== 'linear' ? (
              <SettingRow label={named(`${climbNoun(f.climb)} increment`, unit)} error={wrong('step')}>
                {climbCell(`${climbNoun(f.climb)} increment`, 'step', 2)}
              </SettingRow>
            ) : null}
            {loads ? (
              <SettingRow label={named(help ? 'Assistance decrement' : 'Load increment', loadUnit)} error={wrong('loadStepKg')}>
                <Cell label={help ? 'Assistance decrement' : 'Load increment'} value={f.loadStepKg} unit={loadUnit} order={3} onChange={(loadStepKg) => set({ loadStepKg })} />
              </SettingRow>
            ) : null}
          </FormGroup>

          {load ? (
            <FormGroup>
              <SettingRow
                label="Deload"
                onPress={() => set({ lighter: !f.lighter })}
                about={`A session fails when a working set misses ${range ? `the ${climbNoun(f.climb).toLowerCase()} range’s min` : `the ${f.style === 'linear' ? 'target' : 'starting'} ${what.toLowerCase()}`}. After a set number of failed sessions in a row at one load, ${help ? 'the assistance goes up' : 'the load drops'} by a percentage${loads ? ' and builds back from there' : ' and stays there'}.`}
              >
                <Checkbox label="Deload" checked={f.lighter} onPress={() => set({ lighter: !f.lighter })} />
              </SettingRow>
              {f.lighter ? (
                <>
                  <SettingRow label="Failed sessions" error={wrong('missLimit')}>
                    <Cell label="Failed sessions" value={f.missLimit} unit={null} order={4} onChange={(missLimit) => set({ missLimit })} />
                  </SettingRow>
                  <SettingRow label={help ? 'Assistance increase (%)' : 'Load reduction (%)'} error={wrong('deloadPercent')}>
                    <Cell label={help ? 'Assistance increase, percent' : 'Load reduction, percent'} value={f.deloadPercent} unit={null} order={5} onChange={(deloadPercent) => set({ deloadPercent })} />
                  </SettingRow>
                </>
              ) : null}
            </FormGroup>
          ) : null}

          <SetScheme ex={ex} form={f} display={display} errors={tried ? errors : null} onChange={(sets) => set({ sets })} />
          {saved ? (
            <NavList>
              <NavRow title="Remove progression" tone="danger" glyph="trash" onPress={() => void remove()} />
            </NavList>
          ) : null}
        </View>
      </Screen>
    </AgentEditScope>
  );
}

/** One number of the rule: a length on the wheels, anything else on the pad. */
function Cell({ label, value, unit, order, onChange }: { label: string; value: number | null; unit: UnitId | null; order: number; onChange: (v: number | null) => void }) {
  return (
    <ValueCell wide={unit === 'clock'}>
      <NumberCell si={value ?? undefined} unit={unit} locked={false} placeholder="–" label={label} group="rule" order={order} onCommit={(v) => onChange(v && v > 0 ? v : null)} />
    </ValueCell>
  );
}

/** What the next workout would start with by this rule, from the user's own history. */
function NextSession({ ex, rule, problem, display }: { ex: LibraryExercise; rule: Progression | null; problem: string | null; display: Partial<Record<string, UnitId>> }) {
  const t = useTheme();
  const { units } = useProfile();
  const { engine } = useUserScope();
  const rev = finishedRev(engine);
  const next = useMemo(() => rule && previewRule(engine, ex.id, rule), [engine, ex.id, rule, rev]); // eslint-disable-line react-hooks/exhaustive-deps
  const e = { metrics: ex.metrics, display };
  const labels = next ? setLabels(next.targets.sets) : [];
  return (
    <View accessibilityLiveRegion="polite">
    <Card>
      <CardTitle title="Next session" />
      {next ? (
        <>
          <Body weight="700">{progressionStepName(next.targets.step, ex.metrics)}</Body>
          <View style={{ gap: t.space.xs }}>
            {next.targets.sets.map((s, i) => (
              <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
                <Body weight="700" style={{ minWidth: t.space.lg, textAlign: 'center', color: t.colors.setType[s.type] }}>{labels[i]}</Body>
                <Body style={{ flex: 1, fontVariant: ['tabular-nums'] }}>{setValuesLine(e, s.values, units) || '–'}</Body>
              </View>
            ))}
          </View>
          {next.last ? <Label>{`Last session: ${next.last.sets.map((s) => setValuesLine(e, s.values, units)).filter(Boolean).join(', ')}`}</Label> : null}
        </>
      ) : (
        <Body tone={problem ? 'danger' : 'muted'}>{problem ?? 'Incomplete'}</Body>
      )}
    </Card>
    </View>
  );
}

/** The sets the rule sets up itself, for those who want the same ones everywhere; off, a template or the usual number decides. */
function SetScheme({ ex, form: f, display, errors, onChange }: { ex: LibraryExercise; form: RuleForm; display: Partial<Record<string, UnitId>>; errors: Record<string, string> | null; onChange: (sets: ProgressionSet[]) => void }) {
  const t = useTheme();
  const { units } = useProfile();
  const load = loadMetricOf(ex.metrics);
  const percents = load !== null && load !== 'assistance';
  const on = f.sets.length > 0;
  const plain = (type: SetTypeId): ProgressionSet => ({ type, loadPercent: null, climb: null, restSec: null });
  const begin = (): ProgressionSet[] => {
    const sides = ex.setTypes.includes('left') && ex.setTypes.includes('right');
    const working = Array.from({ length: Math.max(1, ex.defaultSetCount) }, () => (sides ? [plain('left'), plain('right')] : [plain('main')])).flat();
    return [...(ex.setTypes.includes('warmup') ? [{ ...plain('warmup'), loadPercent: percents ? 50 : null }] : []), ...working];
  };
  const put = (i: number, patch: Partial<ProgressionSet>) => onChange(f.sets.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const options = ex.setTypes.map((id) => ({ value: id, label: setType(id).label, mark: { text: setTypeMark(id), color: t.colors.setType[id] } }));
  const labels = setLabels(f.sets);
  const climbUnit = unitFor(f.climb, { display }, units);
  /** One column's share of the row; a header sits straight over its cells. */
  const column = (key: string, child: ReactNode) => (
    <View key={key} style={{ flex: 1 }}>
      {child}
    </View>
  );
  const header = (text: string) => column(text, <Label style={{ textAlign: 'center' }}>{text}</Label>);
  // The rule's own numbers go in these, so there is nothing to type.
  const ruled = (name: string) => <Body tone="muted" style={{ textAlign: 'center' }} accessibilityLabel={`${name}: set by the progression`}>–</Body>;
  return (
    <FormGroup>
      <SettingRow label="Set scheme" onPress={() => onChange(on ? [] : begin())} about={`The same sets every session, in place of the template’s. Working sets follow the progression; warm-ups, drop sets and cool-downs have targets of their own${percents ? ', with the load as a percentage of the working load' : ''}. A set with no rest here keeps the template’s or the exercise’s.`}>
        <Checkbox label="Set scheme" checked={on} onPress={() => onChange(on ? [] : begin())} />
      </SettingRow>
      {on ? (
        <GroupRow>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.space.sm }}>
          <Label style={{ width: CELL_H, textAlign: 'center' }}>Set</Label>
          {percents ? header('Load %') : null}
          {header(columnLabel(f.climb, climbUnit))}
          {header('Rest')}
          <View style={{ width: CELL_H }} />
        </View>
        </GroupRow>
      ) : null}
      {f.sets.map((s, i) => {
        const error = errors?.[`sets.${i}`] ?? errors?.[`sets.${i}.climb`] ?? errors?.[`sets.${i}.loadPercent`];
        const own = !isWorking(s.type);
        return (
          <GroupRow key={i}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
              {/* A set that follows the rule has no numbers of its own. */}
              <MarkSelect<SetTypeId>
                label={`Set ${i + 1}`}
                value={s.type}
                mark={{ text: labels[i]!, color: t.colors.setType[s.type] }}
                options={options}
                onChange={(type) => put(i, isWorking(type) ? { type, loadPercent: null, climb: null } : { type, loadPercent: percents && isWorking(s.type) ? 50 : s.loadPercent })}
              />
              {percents
                ? column('load', own ? <NumberCell si={s.loadPercent ?? undefined} unit={null} locked={false} placeholder="–" label={`Set ${i + 1}, load percent`} group="rule" order={10 + i * 2} onCommit={(n) => put(i, { loadPercent: n && n > 0 ? n : null })} /> : ruled(`Set ${i + 1}, load percent`))
                : null}
              {column('climb', own ? <NumberCell si={s.climb ?? undefined} unit={climbUnit} locked={false} placeholder="–" label={`Set ${i + 1}, ${metric(f.climb).label.toLowerCase()}`} group="rule" order={11 + i * 2} onCommit={(n) => put(i, { climb: n && n > 0 ? n : null })} /> : ruled(`Set ${i + 1}, ${metric(f.climb).label.toLowerCase()}`))}
              {column('rest', <DurationCell sec={s.restSec ?? undefined} locked={false} title={`Set ${i + 1}, rest`} start={DEFAULT_REST_SEC} maxSec={REST_MAX_SEC} clearLabel="Default" format={formatRestClock} onCommit={(restSec) => put(i, { restSec })} />)}
              <IconButton glyph="trash" accessibilityLabel={`Remove set ${i + 1}`} onPress={() => onChange(f.sets.filter((_, j) => j !== i))} />
            </View>
            {error ? <Label tone="danger">{error}</Label> : null}
          </GroupRow>
        );
      })}
      {errors?.sets ? (
        <GroupRow>
          <Label tone="danger">{errors.sets}</Label>
        </GroupRow>
      ) : null}
      {on && f.sets.length < PROGRESSION_SETS_MAX ? <NavRow title="Add set" glyph="plus" tone="accent" onPress={() => onChange([...f.sets, { ...f.sets.at(-1)! }])} /> : null}
    </FormGroup>
  );
}
