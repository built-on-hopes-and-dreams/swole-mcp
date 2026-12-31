import { router } from 'expo-router';
import { View } from 'react-native';
import { SLEEP_TAGS, type CommandInput } from '@swole/shared';
import { quiet } from '../../../../features/diet/actions';
import { DayHeader } from '../../../../features/diet/DayHeader';
import { useShownDay } from '../../../../features/diet/days';
import { useLifestyleSettings } from '../../../../features/diet/hooks';
import { AgentAdding } from '../../../../features/live/AgentAdding';
import { AgentRow } from '../../../../features/live/AgentRow';
import { Hypnogram, METRICS, NightFigures, Nights, NightTags, OverTime, StageBar, VitalsPanel, type MetricId } from '../../../../features/sleep/SleepParts';
import { durationText, clockText } from '../../../../features/sleep/format';
import { useCheckin, useNights, useSleepDay, useSleepSession, useSourceLabels } from '../../../../features/sleep/hooks';
import { baselinesOf, nightsOf, type SleepNight } from '../../../../features/sleep/types';
import { useClock } from '../../../../lib/clock';
import { useTheme } from '../../../../theme/ThemeProvider';
import { PrimaryButton } from '../../../../ui/Button';
import { Chip } from '../../../../ui/Chip';
import { Screen } from '../../../../ui/Screen';
import { SheetTitle } from '../../../../ui/SheetTitle';
import { Skeleton } from '../../../../ui/Skeleton';
import { Card } from '../../../../ui/Card';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { Section } from '../../../../ui/Section';
import { Body, Label } from '../../../../ui/Text';
import { useDialog } from '../../../../ui/dialog/DialogHost';
import { useUserScope } from '../../../../user/UserScope';
import { useCardWidth } from '../../../../ui/page';

const AUTOMATIC = new Set<string>(SLEEP_TAGS.filter((x) => x.automatic).map((x) => x.id));

/**
 * The sleep day (lifestyle S-1…S-5, 2.10): the night's figures (tap one for its definition and source) with its stages, the last
 * nights against the target, tags, vitals against the user's own normal, the check-in, naps, sleep over time, and last where
 * it came from, with a switch when another source recorded the same night. One thing to do stands in the bar at the foot: log sleep.
 * Live: what an agent logs over MCP lands here and glows (X-5).
 */
export default function SleepDayScreen() {
  const clock = useClock();
  const t = useTheme();
  const { engine } = useUserScope();
  const dialog = useDialog();
  const cardWidth = useCardWidth();
  const day = useShownDay();
  const sleep = useSleepDay(day).data;
  const checkin = useCheckin(day)?.value ?? null;
  const labels = useSourceLabels();
  const settings = useLifestyleSettings();
  const nights = nightsOf(sleep);
  const shown = nights.filter((n) => n.shown);
  const main = shown.find((n) => n.isMain) ?? null;
  const naps = shown.filter((n) => !n.isMain);
  const others = nights.filter((n) => !n.shown && n.isMain);
  const session = useSleepSession(main?.id ?? null)?.value ?? null;
  const total = sleep?.days[0] ?? null;
  const nightly = useNights(day);
  const source = (id: string) => labels.get(id) ?? 'Unknown source';

  const define = (id: MetricId) => {
    const m = METRICS.find((x) => x.id === id)!;
    dialog.sheet(() => (
      <View style={{ gap: t.space.md }}>
        <SheetTitle kicker="Sleep" title={m.label} />
        <Body>{m.definition}</Body>
        <Label>{main ? `Source: ${source(main.sourceId)}${main.manual ? ', entered by hand' : ''}.` : ''}</Label>
      </View>
    ));
  };
  const setTags = (n: SleepNight, tags: readonly string[]) => {
    type In = CommandInput<'update_sleep'>;
    // One the app set is taken off by name; the rest is the list as it is now.
    const off = n.tags.filter((x) => AUTOMATIC.has(x) && !tags.includes(x));
    void quiet(engine, 'update_sleep', {
      sleepId: n.id,
      tags: tags.filter((x) => !AUTOMATIC.has(x) || !n.tags.includes(x)) as In['tags'],
      ...(off.length ? { removeTags: off as In['removeTags'] } : {}),
    });
  };
  const prefer = (sourceId: string) =>
    void quiet(engine, 'update_lifestyle_settings', { sourcePreferences: [...(settings?.sourcePreferences ?? []).filter((p) => p.dataKind !== 'sleep'), { dataKind: 'sleep', sourceId }] });

  return (
    <Screen title="Sleep" dock={<PrimaryButton label="Log sleep" onPress={() => router.push('/sleep/log')} />}>
      <View style={{ gap: t.space.lg }}>
        <DayHeader day={day} />
        <AgentAdding root="sleep_sessions" thing="a night of sleep" />
        {!sleep ? (
          <Skeleton width="100%" height={t.size.hypnogram * 3} />
        ) : !main ? (
          <Card>
            <Body tone="muted">No sleep recorded for this night</Body>
          </Card>
        ) : (
          <AgentRow root="sleep_sessions" id={main.id} radius={t.radius.lg}>
            <Card gap="md">
              <NightFigures metrics={main.metrics} day={total} needS={sleep.needS} onPick={define} />
              {session && session.segments.some((s) => s.stage !== 'asleep') ? (
                <Hypnogram segments={session.segments} width={cardWidth} startMin={main.metrics.startMin} endMin={main.metrics.endMin} />
              ) : null}
              {main.metrics.stages ? <StageBar stages={main.metrics.stages} /> : null}
            </Card>
          </AgentRow>
        )}
        {nightly.some((n) => n.totalSleepS != null) ? <Nights nights={nightly} needS={sleep?.needS ?? null} onTrends={() => router.push('/sleep/trends')} /> : null}
        {main ? (
          <Section title="Tags">
            <NightTags tags={main.tags} onChange={(tags) => setTags(main, tags)} />
          </Section>
        ) : null}
        {main && sleep ? <VitalsPanel night={main} baselines={baselinesOf(sleep)} /> : null}
        <Section title="Check-in">
          <AgentRow root="sleep_checkins" id={day}>
            <NavRow badge="note" title={checkin ? `Rested ${checkin.rested} of 5, quality ${checkin.quality} of 5` : 'Check in'} detail={checkin?.note || undefined} onPress={() => router.push('/sleep/checkin')} />
          </AgentRow>
        </Section>
        {naps.length ? (
          <Section title="Naps">
            {naps.map((n) => (
              <AgentRow key={n.id} root="sleep_sessions" id={n.id}>
                <NavRow badge="sleep"
                  title={`${n.metrics.startMin != null ? clock(clockText(n.metrics.startMin)) : ''} – ${n.metrics.endMin != null ? clock(clockText(n.metrics.endMin)) : ''}`}
                  detail={n.metrics.totalSleepS != null ? durationText(n.metrics.totalSleepS) : undefined}
                  onPress={() => router.push({ pathname: '/sleep/log', params: { id: n.id } })}
                />
              </AgentRow>
            ))}
          </Section>
        ) : null}
        {sleep ? <OverTime sleep={sleep} /> : null}
        {settings ? (
          <NavList>
            <NavRow plain="reading" title="Sleep target" value={settings.sleepNeedS ? durationText(settings.sleepNeedS) : 'Set'} onPress={() => router.push('/sleep/target')} />
            {main ? <NavRow plain="reading" title="Source" value={source(main.sourceId)} onPress={() => router.push({ pathname: '/sleep/log', params: { id: main.id } })} /> : null}
            {others.map((o) => (
              <NavRow plain="reading"
                key={o.id}
                title={source(o.sourceId)}
                detail={o.metrics.totalSleepS != null ? durationText(o.metrics.totalSleepS) : undefined}
                endFilled
                end={<Chip label="Use" onPress={() => prefer(o.sourceId)} />}
              />
            ))}
          </NavList>
        ) : null}
      </View>
    </Screen>
  );
}
