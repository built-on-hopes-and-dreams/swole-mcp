import { useMemo, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PROGRESSION_LINES, PROGRESSION_SETS_MAX, WORKING_SET_TYPES, loadMetricOf, metric, offeredSetTypes, setLabels, setType, usableUnits, type ClimbMetric, type Progression, type ProgressionSet, type SetTypeId, type UnitId } from '@swole/shared';
import { useLiveDraft } from '../../../../data/hooks';
import { useLiveMarkView } from '../../../../data/useMarks';
import { guarded } from '../../../../features/diet/actions';
import { useExercise, useExercisePref } from '../../../../features/exercises/catalog';
import type { LibraryExercise } from '../../../../features/exercises/library';
import { climbsOf, firstForm, formOf, previewRule, restyled, ruleOf, ruleSentences, type ProgressionStyle, type RuleForm } from '../../../../features/exercises/progression';
import { useProfile } from '../../../../features/profile/data';
import { REST_MAX_SEC, DEFAULT_REST_SEC, setValuesLine, unitFor } from '../../../../features/workout/format';
import { finishedRev } from '../../../../features/workout/read';
import { useTheme } from '../../../../theme/ThemeProvider';
import { AgentEditScope } from '../../../../ui/AgentEdit';
import { GhostButton, PrimaryButton } from '../../../../ui/Button';
import { ChangedElsewhere } from '../../../../ui/ChangedElsewhere';
import { ChipChoice } from '../../../../ui/ChipSelect';
import { DurationField } from '../../../../ui/DurationField';
import { FieldFrame } from '../../../../ui/FieldFrame';
import { IconButton } from '../../../../ui/IconButton';
import { NumberCell } from '../../../../ui/NumberCell';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { SelectField } from '../../../../ui/SelectField';
import { setTypeMark } from '../../../../ui/SetMark';
import { Body, Kicker, Label } from '../../../../ui/Text';
import { TextButton } from '../../../../ui/TextButton';
import { ToggleRow } from '../../../../ui/ToggleRow';
import { useDialog } from '../../../../ui/dialog/DialogHost';
import { useUserScope } from '../../../../user/UserScope';

/**
 * An exercise's progression rule (ADR 0069): how its targets move on from what was done last time, wherever
 * it stands. Every change of the form shows, at the top, the very sets the next workout would start with.
 */
export default function ProgressionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { units } = useProfile();
  const ex = useExercise(id);
  const pref = useExercisePref(id);
  const e = useMemo(() => ex && { ...ex, setTypes: offeredSetTypes(ex) }, [ex]);
  if (!e || climbsOf(e).length === 0)
    return (
      <Screen>
        <PageHeader eyebrow="Progression rule" title={ex?.name ?? 'Unknown exercise'} />
        <Body tone="muted">Nothing this exercise records can go up by itself.</Body>
      </Screen>
    );
  const display = usableUnits(pref?.units ?? {}, e.metrics) as Partial<Record<string, UnitId>>;
  return <Editor key={id} ex={e} saved={pref?.progression ?? null} display={display} first={firstForm(e, units, display)!} />;
}

const STYLE_LABELS: Record<ProgressionStyle, (weighted: boolean) => string> = {
  range: (w) => (w ? 'More, then heavier' : 'Up to a top'),
  weight: () => 'Heavier every time',
  more: () => 'Always a little more',
};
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
  const styles = (load ? ['range', 'weight', 'more'] : ['range', 'more']) as ProgressionStyle[];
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
    const yes = await dialog.confirm({ title: 'Remove this rule?', message: `${ex.name} goes back to your templates’ numbers.`, confirmLabel: 'Remove', tone: 'danger' });
    if (yes && (await guarded(() => engine.run('set_exercise_preference', { exerciseId: ex.id, progression: null })))) router.back();
  };

  /** One number of the climbing column. */
  const climbField = (label: string, field: 'from' | 'to' | 'step', order: number) => (
    <View style={{ flex: 1, minWidth: 96 }}>
      <Amount label={label} climb={f.climb} value={f[field]} unit={unitFor(f.climb, { display }, units)} error={wrong(field)} order={order} onChange={(v) => set({ [field]: v })} />
    </View>
  );

  return (
    <AgentEditScope editing={agent.editing} shown={agent.shown} what="exercise" inset={insets.top} style={{ flex: 1 }}>
      <Screen footer={<PrimaryButton label={saved ? 'Save' : 'Use this rule'} onPress={() => void save()} />}>
        <PageHeader eyebrow="Progression rule" title={ex.name} sub="Fills in your targets from what you did last time, in every workout and template." />
        <View style={{ gap: t.space.xl }}>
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
          <NextTime ex={ex} rule={rule} display={display} />

          {climbs.length > 1 ? (
            <ChipChoice<ClimbMetric>
              label="What goes up"
              options={climbs.map((m) => ({ value: m, label: metric(m).label }))}
              value={f.climb}
              // Another column: its numbers mean nothing here, so its own usual ones come in.
              onChange={(climb) => setForm({ ...restyled({ ...f, climb, from: null, to: null, step: null }, f.style, ex, units, display), sets: f.sets.map((s) => ({ ...s, climb: null })) })}
            />
          ) : null}
          <ChipChoice<ProgressionStyle> label="How" options={styles.map((s) => ({ value: s, label: STYLE_LABELS[s](!!load) }))} value={f.style} onChange={(style) => setForm(restyled(f, style, ex, units, display))} />
          <View style={{ gap: t.space.md }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.md }}>
              {climbField(f.style === 'weight' ? 'Every set' : 'From', 'from', 0)}
              {f.style === 'range' ? climbField('To', 'to', 1) : null}
              {f.style !== 'weight' ? climbField('More each time', 'step', 2) : null}
            </View>
            {load && f.style !== 'more' ? (
              <FieldFrame label={help ? 'Then less help' : f.style === 'weight' ? 'More weight each time' : 'Then add weight'} error={wrong('loadStepKg')} hint={f.style === 'range' ? 'Leave it empty to keep the weight.' : undefined}>
                <NumberCell si={f.loadStepKg ?? undefined} unit={loadUnit} locked={false} label="Weight to add" group="rule" order={3} onCommit={(kg) => set({ loadStepKg: kg && kg > 0 ? kg : null })} />
              </FieldFrame>
            ) : null}
          </View>

          {load ? (
            <View style={{ gap: t.space.sm }}>
              <ToggleRow label={help ? 'Give me more help when I’m stuck' : 'Go lighter when I’m stuck'} detail="After missing the bottom of the range" checked={f.lighter} onToggle={() => set({ lighter: !f.lighter })} />
              {f.lighter ? (
                <View style={{ flexDirection: 'row', gap: t.space.md }}>
                  <View style={{ flex: 1 }}>
                    <FieldFrame label="Misses in a row" error={wrong('missLimit')}>
                      <NumberCell si={f.missLimit ?? undefined} unit={null} locked={false} label="Misses in a row" group="rule" order={4} onCommit={(n) => set({ missLimit: n && n > 0 ? n : null })} />
                    </FieldFrame>
                  </View>
                  <View style={{ flex: 1 }}>
                    <FieldFrame label={help ? 'More help (%)' : 'Lighter by (%)'} error={wrong('deloadPercent')}>
                      <NumberCell si={f.deloadPercent ?? undefined} unit={null} locked={false} label="Percent" group="rule" order={5} onCommit={(n) => set({ deloadPercent: n && n > 0 ? n : null })} />
                    </FieldFrame>
                  </View>
                </View>
              ) : null}
            </View>
          ) : null}

          <SetsForm ex={ex} form={f} display={display} errors={tried ? errors : null} onChange={(sets) => set({ sets })} />

          {rule ? (
            <View style={{ gap: t.space.xs }}>
              <Kicker>In words</Kicker>
              {ruleSentences(rule, ex, units, display).map((s) => (
                <Body key={s} tone="muted">{s}</Body>
              ))}
            </View>
          ) : null}
          {saved ? <GhostButton label="Remove rule" tone="danger" glyph="trash" onPress={() => void remove()} /> : null}
        </View>
      </Screen>
    </AgentEditScope>
  );
}

/** One number of what climbs: a length on the wheels, anything else on the pad. */
function Amount({ label, climb, value, unit, error, order, onChange }: { label: string; climb: ClimbMetric; value: number | null; unit: UnitId | null; error?: string | null; order: number; onChange: (v: number | null) => void }) {
  if (climb === 'duration') return <DurationField label={label} value={value} onChange={onChange} start={30} maxSec={7200} error={error} />;
  return (
    <FieldFrame label={label} error={error}>
      <NumberCell si={value ?? undefined} unit={unit} locked={false} label={label} group="rule" order={order} onCommit={(v) => onChange(v && v > 0 ? v : null)} />
    </FieldFrame>
  );
}

/** What the next workout would start with by this rule, from the user's own history. */
function NextTime({ ex, rule, display }: { ex: LibraryExercise; rule: Progression | null; display: Partial<Record<string, UnitId>> }) {
  const t = useTheme();
  const { units } = useProfile();
  const { engine } = useUserScope();
  const rev = finishedRev(engine);
  const next = useMemo(() => rule && previewRule(engine, ex.id, rule), [engine, ex.id, rule, rev]); // eslint-disable-line react-hooks/exhaustive-deps
  const e = { metrics: ex.metrics, display };
  const labels = next ? setLabels(next.targets.sets) : [];
  return (
    <View style={{ gap: t.space.sm, padding: t.space.md, borderRadius: t.radius.md, borderWidth: t.effects.stroke, borderColor: t.colors.edge, backgroundColor: t.colors.surface }} accessibilityLiveRegion="polite">
      <Kicker>Next time</Kicker>
      {next ? (
        <>
          <Body weight="700">{PROGRESSION_LINES[next.targets.step]}</Body>
          <View style={{ gap: t.space.xs }}>
            {next.targets.sets.map((s, i) => (
              <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
                <Body weight="700" style={{ minWidth: t.space.lg, textAlign: 'center', color: t.colors.setType[s.type] }}>{labels[i]}</Body>
                <Body style={{ flex: 1, fontVariant: ['tabular-nums'] }}>{setValuesLine(e, s.values, units) || 'Your choice'}</Body>
              </View>
            ))}
          </View>
          <Label>
            {next.last
              ? `Last time: ${next.last.sets.map((s) => setValuesLine(e, s.values, units)).filter(Boolean).join(', ')}`
              : 'You haven’t done this one yet, so it starts with your usual numbers.'}
          </Label>
        </>
      ) : (
        <Body tone="muted">Fill in the numbers below to see your next sets.</Body>
      )}
    </View>
  );
}

/** The sets the rule sets up itself, for those who want the same ones everywhere; off, a template or the usual number decides. */
function SetsForm({ ex, form: f, display, errors, onChange }: { ex: LibraryExercise; form: RuleForm; display: Partial<Record<string, UnitId>>; errors: Record<string, string> | null; onChange: (sets: ProgressionSet[]) => void }) {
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
  return (
    <View style={{ gap: t.space.md }}>
      <ToggleRow label="Set up my sets too" detail={on ? 'The same sets every time, whatever the template has' : 'Off: as many as the template has, or your usual number'} checked={on} onToggle={() => onChange(on ? [] : begin())} />
      {f.sets.map((s, i) => {
        const error = errors?.[`sets.${i}`] ?? errors?.[`sets.${i}.climb`] ?? errors?.[`sets.${i}.loadPercent`];
        return (
          <View key={i} style={{ gap: t.space.sm, paddingBottom: t.space.md, borderBottomWidth: t.effects.hairline, borderColor: t.colors.line }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.space.sm }}>
              <View style={{ flex: 3 }}>
                {/* A set that follows the rule has no numbers of its own. */}
                <SelectField<SetTypeId> label={`Set ${i + 1}`} value={s.type} options={options} onChange={(type) => put(i, isWorking(type) ? { type, loadPercent: null, climb: null } : { type, loadPercent: percents && isWorking(s.type) ? 50 : s.loadPercent })} />
              </View>
              <View style={{ flex: 2 }}>
                <DurationField label="Rest" value={s.restSec} onChange={(restSec) => put(i, { restSec })} start={DEFAULT_REST_SEC} maxSec={REST_MAX_SEC} none="Usual" />
              </View>
              <IconButton glyph="trash" accessibilityLabel={`Remove set ${i + 1}`} onPress={() => onChange(f.sets.filter((_, j) => j !== i))} />
            </View>
            {!isWorking(s.type) ? (
              <View style={{ flexDirection: 'row', gap: t.space.md }}>
                {percents ? (
                  <View style={{ flex: 1 }}>
                    <FieldFrame label="% of your weight">
                      <NumberCell si={s.loadPercent ?? undefined} unit={null} locked={false} label={`Set ${i + 1}, percent of the working weight`} group="rule" order={10 + i * 2} onCommit={(n) => put(i, { loadPercent: n && n > 0 ? n : null })} />
                    </FieldFrame>
                  </View>
                ) : null}
                <View style={{ flex: 1 }}>
                  <Amount label={metric(f.climb).label} climb={f.climb} value={s.climb} unit={unitFor(f.climb, { display }, units)} order={11 + i * 2} onChange={(climb) => put(i, { climb })} />
                </View>
              </View>
            ) : null}
            {error ? <Label tone="danger">{error}</Label> : null}
          </View>
        );
      })}
      {errors?.sets ? <Label tone="danger">{errors.sets}</Label> : null}
      {on && f.sets.length < PROGRESSION_SETS_MAX ? <TextButton label="Add a set" glyph="plus" onPress={() => onChange([...f.sets, { ...f.sets.at(-1)! }])} /> : null}
    </View>
  );
}
