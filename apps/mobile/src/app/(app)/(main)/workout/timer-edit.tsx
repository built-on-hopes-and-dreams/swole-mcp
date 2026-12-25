import { useMemo, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TIMER_CHECKPOINTS_MAX, TIMER_COUNT_MAX_SEC, TIMER_EVERY_SEC, TIMER_LEAD_MAX_SEC, TIMER_MAX_SEC, TIMER_STARTERS, cuesOf, timerSchema, type Timer } from '@swole/shared';
import { WorkoutAlert } from '../../../../../modules/workout-alert';
import { useLiveDraft } from '../../../../data/hooks';
import { useLiveMarkView } from '../../../../data/useMarks';
import { guarded } from '../../../../features/diet/actions';
import { VoiceNote } from '../../../../features/workout/TimerSheets';
import { useVoice } from '../../../../features/workout/timers';
import { useTheme } from '../../../../theme/ThemeProvider';
import { AgentEditScope } from '../../../../ui/AgentEdit';
import { PrimaryButton } from '../../../../ui/Button';
import { ChangedElsewhere } from '../../../../ui/ChangedElsewhere';
import { DurationField } from '../../../../ui/DurationField';
import { formatDuration } from '../../../../ui/duration/format';
import { Field } from '../../../../ui/Field';
import { FormGroup, GroupRow } from '../../../../ui/FormGroup';
import { FieldPair } from '../../../../ui/FieldPair';
import { IconButton } from '../../../../ui/IconButton';
import { Screen } from '../../../../ui/Screen';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { SelectField } from '../../../../ui/SelectField';
import { Body } from '../../../../ui/Text';
import { useDialog } from '../../../../ui/dialog/DialogHost';
import { useUserScope } from '../../../../user/UserScope';
import { Section } from '../../../../ui/Section';

type Form = Omit<Timer, 'id' | 'createdAt' | 'updatedAt'>;
const BLANK: Form = { name: '', direction: 'up', durationSec: null, leadSec: 5, everySec: 10, countdownSec: 0, checkpoints: [] };
const formOf = ({ id: _i, createdAt: _c, updatedAt: _u, ...f }: Timer): Form => f;

const MODES = [
  { value: 'up', label: 'Stopwatch' },
  { value: 'down', label: 'Timer' },
] as const;

/** Make or change one timer: which way it counts, how long, and what it says when. What it will say is listed as it is set up. */
export default function TimerEdit() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const dialog = useDialog();
  const voice = useVoice();
  const { engine, marks } = useUserScope();
  const params = useLocalSearchParams<{ id?: string; starter?: string }>();
  const read = () => {
    const own = params.id ? engine.aggregate('timer', { id: params.id }) : null;
    return { form: own ? formOf(own.value) : (TIMER_STARTERS.find((s) => s.name === params.starter) ?? BLANK), version: own ? String(own.root.version) : null };
  };
  const [seed, setSeed] = useState(read);
  const [f, setForm] = useState<Form>(seed.form);
  const [tried, setTried] = useState(false);
  const set = (patch: Partial<Form>) => setForm((cur) => ({ ...cur, ...patch }));
  const reload = () => {
    const next = read();
    setSeed(next);
    setForm(next.form);
  };
  const dirty = JSON.stringify(f) !== JSON.stringify(seed.form);
  const editing = params.id && seed.version ? params.id : null;
  const live = useLiveDraft(engine, { root: 'timer_presets', key: editing ? { id: editing } : null, base: seed.version, dirty, reload });
  const agent = useLiveMarkView(marks, 'timer_presets', editing, dirty);

  const checked = useMemo(() => {
    const r = timerSchema.safeParse({ ...f, name: f.name.trim(), id: '00000000-0000-4000-8000-000000000000', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' });
    return new Map(r.success ? [] : r.error.issues.map((i) => [i.path.join('.'), i.message]));
  }, [f]);
  const nameError = f.name.trim() ? null : 'Give it a name';
  const down = f.direction === 'down';
  const says = down && f.durationSec === null ? [] : cuesOf(f, f.durationSec);

  const saving = useRef(false);
  const save = async () => {
    setTried(true);
    if (nameError || checked.size || saving.current) return;
    saving.current = true;
    const form = { ...f, name: f.name.trim(), checkpoints: [...f.checkpoints].sort((a, b) => a.atSec - b.atSec) };
    // One deleted elsewhere and kept here is made again.
    const exists = editing && engine.aggregate('timer', { id: editing });
    const done = await guarded(() => (exists ? engine.run('update_timer', { timerId: editing, ...form }) : engine.run('create_timer', form)));
    saving.current = false;
    if (done) router.back();
  };
  const remove = async () => {
    if (!editing) return;
    const yes = await dialog.confirm({ title: `Delete ${seed.form.name}?`, message: 'Exercises timed with it ask for another the next time.', confirmLabel: 'Delete', tone: 'danger' });
    if (yes && (await guarded(() => engine.run('delete_timer', { timerId: editing })))) router.back();
  };

  return (
    <AgentEditScope editing={agent.editing} shown={agent.shown} what="timer" inset={insets.top} style={{ flex: 1 }}>
      <Screen title={editing ? 'Edit timer' : 'New timer'} footer={<PrimaryButton label="Save" onPress={() => void save()} />}>
        <View style={{ gap: t.space.lg }}>
          {live.state.kind === 'changed' || live.state.kind === 'deleted' ? (
            <ChangedElsewhere
              kind={live.state.kind}
              what="timer"
              by={agent.latestBy}
              onLoad={() => {
                agent.replay();
                reload();
              }}
              onKeep={live.keep}
              onDiscard={() => router.back()}
            />
          ) : null}
          <FormGroup>
            <Field label="Name" value={f.name} onChangeText={(name) => set({ name })} placeholder="Plank, Farmer’s carry…" maxLength={40} error={tried ? nameError : null} />
            <SelectField label="Mode" options={MODES} value={f.direction} onChange={(direction) => set({ direction, durationSec: direction === 'down' ? (f.durationSec ?? 60) : f.durationSec })} />
            <DurationField label="Goal" value={f.durationSec} onChange={(durationSec) => set({ durationSec })} start={60} maxSec={TIMER_MAX_SEC} none={down ? undefined : 'None'} error={tried ? checked.get('durationSec') : null} />
          </FormGroup>
          <FormGroup>
            <DurationField trailing label="Lead-in time" value={f.leadSec || null} onChange={(sec) => set({ leadSec: sec ?? 0 })} start={5} maxSec={TIMER_LEAD_MAX_SEC} none="None" />
            <DurationField trailing label="Announcement interval" value={f.everySec} onChange={(everySec) => set({ everySec })} start={10} maxSec={TIMER_EVERY_SEC.max} step={(f.everySec ?? 0) % 5 ? 1 : 5} none="Never" error={checked.get('everySec')} />
            {f.durationSec !== null ? <DurationField trailing label="Final countdown" value={f.countdownSec || null} onChange={(sec) => set({ countdownSec: sec ?? 0 })} start={5} maxSec={TIMER_COUNT_MAX_SEC} none="None" /> : null}
          </FormGroup>
          <Section title="Checkpoints">
            {f.checkpoints.map((c, i) => {
              const put = (patch: Partial<typeof c>) => set({ checkpoints: f.checkpoints.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
              return (
                <GroupRow key={i}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: t.space.sm }}>
                  <FieldPair
                    timeFirst
                    time={<DurationField label="Time" value={c.atSec} onChange={(sec) => sec && put({ atSec: sec })} start={30} maxSec={TIMER_MAX_SEC} error={checked.get(`checkpoints.${i}.atSec`)} />}
                    text={<Field label="Announcement" value={c.say} onChangeText={(say) => put({ say })} placeholder="Keep going" maxLength={60} />}
                  />
                  <View style={{ paddingTop: t.space.lg }}>
                    <IconButton glyph="trash" accessibilityLabel={`Remove the checkpoint at ${formatDuration(c.atSec)}`} onPress={() => set({ checkpoints: f.checkpoints.filter((_, j) => j !== i) })} />
                  </View>
                </View>
                </GroupRow>
              );
            })}
            {f.checkpoints.length < TIMER_CHECKPOINTS_MAX ? (
              <NavRow title="Add checkpoint" glyph="plus" tone="accent" onPress={() => set({ checkpoints: [...f.checkpoints, { atSec: nextAt(f), say: '' }] })} />
            ) : null}
          </Section>
          <VoiceNote />
          {says.length ? (
            <Section title="Announcements">
              {says.slice(0, SHOWN).map((c) => (
                <GroupRow key={c.atSec}>
                  <View style={{ flexDirection: 'row', gap: t.space.md }}>
                    <Body tone="muted" style={{ minWidth: t.space.xl * 2, fontVariant: ['tabular-nums'] }}>{formatDuration(c.atSec)}</Body>
                    <Body style={{ flex: 1 }}>{c.text}</Body>
                  </View>
                </GroupRow>
              ))}
              {voice === 'ready' ? <NavRow title="Play sample" glyph="voice" tone="accent" onPress={() => WorkoutAlert?.say((says.find((c) => /[a-z]\. /.test(c.text)) ?? says[0]!).text)} /> : null}
            </Section>
          ) : null}
          {editing ? (
            <NavList>
              <NavRow title="Delete timer" tone="danger" glyph="trash" onPress={() => void remove()} />
            </NavList>
          ) : null}
        </View>
      </Screen>
    </AgentEditScope>
  );
}

/** How many of its announcements the screen lists. */
const SHOWN = 6;

/** A free moment for a new checkpoint, 30 seconds apart. */
function nextAt(f: Form): number {
  const taken = new Set(f.checkpoints.map((c) => c.atSec));
  const top = f.durationSec ?? TIMER_MAX_SEC;
  for (let at = 30; at < top; at += 30) if (!taken.has(at)) return at;
  for (let at = 5; at < top; at++) if (!taken.has(at)) return at;
  return top;
}
