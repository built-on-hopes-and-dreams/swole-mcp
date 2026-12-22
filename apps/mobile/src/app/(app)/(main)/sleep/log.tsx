import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { type SleepSession } from '@swole/shared';
import { guarded, undoable } from '../../../../features/diet/actions';
import { dayTitle, useShownDay } from '../../../../features/diet/days';
import { dayOfAt } from '../../../../features/body/hooks';
import { CLOCK_TIME, clockOf, clockText } from '../../../../features/lifestyle/time';
import { useLiveForm } from '../../../../features/live/useLiveForm';
import { manualInstants } from '../../../../features/sleep/entry';
import { useManualPrefill, useSleepSession } from '../../../../features/sleep/hooks';
import { useTheme } from '../../../../theme/ThemeProvider';
import { AgentEditScope } from '../../../../ui/AgentEdit';
import { PrimaryButton } from '../../../../ui/Button';
import { ChangedElsewhere } from '../../../../ui/ChangedElsewhere';
import { Chip } from '../../../../ui/Chip';
import { Collapsible } from '../../../../ui/Collapsible';
import { Drawer, useDrawer } from '../../../../ui/drawer/Drawer';
import { Field } from '../../../../ui/Field';
import { FieldFrame } from '../../../../ui/FieldFrame';
import { NumberCell } from '../../../../ui/NumberCell';
import { Skeleton } from '../../../../ui/Skeleton';
import { Display, Label } from '../../../../ui/Text';
import { TextButton } from '../../../../ui/TextButton';
import { useUserScope } from '../../../../user/UserScope';

/**
 * Log sleep (lifestyle S-1, 2.10): fell asleep and woke up, prefilled with the median of the last 14
 * manual nights, so a usual night is one tap; More for getting into bed and up, when you started
 * trying to sleep, awakenings and minutes awake; nap or main sleep. With `id` it changes that night
 * (live, like every editor) and can delete it with Undo.
 */
export default function SleepSheet() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const t = useTheme();
  const saved = useSleepSession(id ?? null);
  return (
    <Drawer
      heightRatio={t.size.drawer.xl}
      header={
        <View style={{ gap: t.space.xs }}>
          <Label>{id ? 'Change' : 'Sleep'}</Label>
          <Display size={t.type.title}>{id ? 'Night' : 'Log sleep'}</Display>
        </View>
      }
    >
      {id && !saved ? <Skeleton width="100%" height={t.size.skeleton.sheet} /> : <SleepForm saved={saved ? { value: saved.value, version: String(saved.root.version) } : null} />}
    </Drawer>
  );
}

const clockOr = (at: string | null) => (at ? clockOf(at) : '');

function SleepForm({ saved }: { saved: { value: SleepSession; version: string } | null }) {
  const t = useTheme();
  const { engine } = useUserScope();
  const drawer = useDrawer();
  const shownDay = useShownDay();
  const prefill = useManualPrefill();
  const day = saved ? dayOfAt(saved.value.endAt) : shownDay;
  const [more, setMore] = useState(false);
  const f = useLiveForm({
    root: 'sleep_sessions',
    id: saved?.value.id ?? null,
    version: saved?.version ?? null,
    seed: () => {
      const s = saved?.value;
      return {
        start: s ? clockOf(s.startAt) : prefill ? clockText(prefill.startMin) : '',
        end: s ? clockOf(s.endAt) : prefill ? clockText(prefill.endMin) : '',
        inBed: clockOr(s?.inBedAt ?? null),
        outOfBed: clockOr(s?.outOfBedAt ?? null),
        trySleep: clockOr(s?.reported.trySleepAt ?? null),
        awakenings: s?.reported.awakenings ?? null,
        awakeMin: s?.reported.awakeS != null ? Math.round(s.reported.awakeS / 60) : null,
        main: s ? s.isMain : true,
      };
    },
  });
  const v = f.form;
  const optOk = (x: string) => x === '' || CLOCK_TIME.test(x);
  const ok = CLOCK_TIME.test(v.start) && CLOCK_TIME.test(v.end) && v.start !== v.end && optOk(v.inBed) && optOk(v.outOfBed) && optOk(v.trySleep) && (!saved || f.dirty);
  const save = async () => {
    if (!ok) return;
    const at = manualInstants(day, v, saved?.value ?? null);
    const reported = { awakenings: v.awakenings, awakeS: v.awakeMin != null ? v.awakeMin * 60 : null };
    const r = saved
      ? await guarded(() =>
          engine.run('update_sleep', {
            sleepId: saved.value.id,
            version: f.version ?? undefined,
            ...(v.start !== f.base.start || v.end !== f.base.end ? { startAt: at.startAt, endAt: at.endAt } : {}),
            ...(v.inBed !== f.base.inBed ? { inBedAt: at.inBedAt } : {}),
            ...(v.outOfBed !== f.base.outOfBed ? { outOfBedAt: at.outOfBedAt } : {}),
            ...(v.trySleep !== f.base.trySleep ? { trySleepAt: at.trySleepAt } : {}),
            ...(v.awakenings !== f.base.awakenings ? { awakenings: reported.awakenings } : {}),
            ...(v.awakeMin !== f.base.awakeMin ? { awakeS: reported.awakeS } : {}),
            ...(v.main !== f.base.main ? { main: v.main } : {}),
          }),
        )
      : await guarded(() =>
          engine.run('log_sleep', {
            startAt: at.startAt,
            endAt: at.endAt,
            main: v.main,
            ...(at.inBedAt ? { inBedAt: at.inBedAt } : {}),
            ...(at.outOfBedAt ? { outOfBedAt: at.outOfBedAt } : {}),
            ...(at.trySleepAt ? { trySleepAt: at.trySleepAt } : {}),
            ...(reported.awakenings != null ? { awakenings: reported.awakenings } : {}),
            ...(reported.awakeS != null ? { awakeS: reported.awakeS } : {}),
          }),
        );
    if (r) drawer.close();
  };
  const time = (label: string, key: 'start' | 'end' | 'inBed' | 'outOfBed' | 'trySleep', placeholder: string, optional = false) => (
    <Field
      label={label}
      value={v[key]}
      onChangeText={(x) => f.set(key, x)}
      placeholder={placeholder}
      maxLength={5}
      keyboardType="numbers-and-punctuation"
      error={(optional ? optOk(v[key]) : CLOCK_TIME.test(v[key]) || v[key] === '') ? null : 'A time like 23:30'}
    />
  );
  return (
    <AgentEditScope editing={f.agent.editing} shown={f.agent.shown} what="night" style={{ flex: 1, paddingHorizontal: t.space.lg, gap: t.space.md }}>
      {f.live.state.kind === 'changed' || f.live.state.kind === 'deleted' ? (
        <ChangedElsewhere
          kind={f.live.state.kind}
          what="night"
          by={f.agent.latestBy}
          onLoad={() => {
            f.agent.replay();
            f.reload();
          }}
          onKeep={f.live.keep}
          onDiscard={() => drawer.close()}
        />
      ) : null}
      <Label>{`Woke up ${dayTitle(day).toLowerCase()}${prefill && !saved ? '. Your usual times are filled in.' : '.'}`}</Label>
      <View style={{ flexDirection: 'row', gap: t.space.md }}>
        <View style={{ flex: 1 }}>{time('Fell asleep', 'start', '23:30')}</View>
        <View style={{ flex: 1 }}>{time('Woke up', 'end', '07:00')}</View>
      </View>
      <View style={{ flexDirection: 'row', gap: t.space.sm }} accessibilityLabel="Kind of sleep">
        <Chip label="Main sleep" active={v.main} onPress={() => f.set('main', true)} />
        <Chip label="Nap" active={!v.main} onPress={() => f.set('main', false)} />
      </View>
      <Chip label={more ? 'Less' : 'More'} glyph="chevron.down" onPress={() => setMore(!more)} />
      <Collapsible open={more} resize="spring">
        <View style={{ gap: t.space.md }}>
          <View style={{ flexDirection: 'row', gap: t.space.md }}>
            <View style={{ flex: 1 }}>{time('Into bed', 'inBed', '23:00', true)}</View>
            <View style={{ flex: 1 }}>{time('Out of bed', 'outOfBed', '07:15', true)}</View>
          </View>
          {time('Started trying to sleep', 'trySleep', '23:15', true)}
          <View style={{ flexDirection: 'row', gap: t.space.md }}>
            <View style={{ flex: 1 }}>
              <FieldFrame label="Awakenings">
                <NumberCell si={v.awakenings ?? undefined} unit={null} locked={false} label="Awakenings" group="sleep" order={0} onCommit={(n) => f.set('awakenings', n != null && n >= 0 ? Math.round(n) : null)} />
              </FieldFrame>
            </View>
            <View style={{ flex: 1 }}>
              <FieldFrame label="Minutes awake">
                <NumberCell si={v.awakeMin ?? undefined} unit={null} locked={false} label="Minutes awake" group="sleep" order={1} onCommit={(n) => f.set('awakeMin', n != null && n >= 0 ? Math.round(n) : null)} />
              </FieldFrame>
            </View>
          </View>
          <Label>Minutes awake after first falling asleep are taken off your total; without them it reads "up to".</Label>
        </View>
      </Collapsible>
      <PrimaryButton label="Save" disabled={!ok} onPress={() => void save()} />
      {saved ? <TextButton label="Delete" tone="muted" onPress={() => drawer.close(() => void undoable(engine, 'delete_sleep', { sleepId: saved.value.id }, 'Deleted the night'))} /> : null}
    </AgentEditScope>
  );
}
