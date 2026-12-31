import { router } from 'expo-router';
import { View } from 'react-native';
import { SLEEP_TAGS, type CommandInput } from '@swole/shared';
import { quiet } from '../../../../features/diet/actions';
import { DayHeader } from '../../../../features/diet/DayHeader';
import { useShownDay } from '../../../../features/diet/days';
import { useLifestyleSettings } from '../../../../features/diet/hooks';
import { AgentAdding } from '../../../../features/live/AgentAdding';
import { AgentRow } from '../../../../features/live/AgentRow';
import { Hypnogram, METRICS, MetricGrid, OverTime, StageBar, TagChips, VitalsPanel, type MetricId } from '../../../../features/sleep/SleepParts';
import { durationText, clockText } from '../../../../features/sleep/format';
import { useCheckin, useSleepDay, useSleepSession, useSourceLabels } from '../../../../features/sleep/hooks';
import { baselinesOf, nightsOf, type SleepNight } from '../../../../features/sleep/types';
import { useClock } from '../../../../lib/clock';
import { useTheme } from '../../../../theme/ThemeProvider';
import { GhostButton, PrimaryButton } from '../../../../ui/Button';
import { Chip } from '../../../../ui/Chip';
import { PageNote } from '../../../../ui/PageNote';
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
 * The sleep day (lifestyle S-1…S-5, 2.10): last night's hypnogram, its figures (tap one for its
 * definition and source), overnight vitals against the user's own normal, tags, the check-in, the
 * source line with a switch when another source recorded the same night, naps, and sleep over time.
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
  const toggleTag = (n: SleepNight, tag: string, on: boolean) => {
    const userOn = n.tags.filter((x) => !AUTOMATIC.has(x) && x !== tag);
    type In = CommandInput<'update_sleep'>;
    void quiet(engine, 'update_sleep', {
      sleepId: n.id,
      tags: (on ? [...userOn, tag] : userOn) as In['tags'],
      ...(!on && AUTOMATIC.has(tag) ? { removeTags: [tag] as In['removeTags'] } : {}),
    });
  };
  const prefer = (sourceId: string) =>
    void quiet(engine, 'update_lifestyle_settings', { sourcePreferences: [...(settings?.sourcePreferences ?? []).filter((p) => p.dataKind !== 'sleep'), { dataKind: 'sleep', sourceId }] });

  const footer = (
    <View style={{ flexDirection: 'row', gap: t.space.sm }}>
      <PrimaryButton label="Log sleep" style={{ flex: 1 }} onPress={() => router.push('/sleep/log')} />
      <GhostButton label={checkin ? 'Change check-in' : 'Check in'} tone="accent" onPress={() => router.push('/sleep/checkin')} />
    </View>
  );
  return (
    <Screen title="Sleep" footer={footer}>
      <PageNote>{total ? `${total.upTo ? 'Up to ' : ''}${durationText(total.totalSleepS)} in all${total.naps ? `, with ${total.naps} ${total.naps === 1 ? 'nap' : 'naps'}` : ''}` : undefined}</PageNote>
      <View style={{ gap: t.space.xl }}>
        <DayHeader day={day} />
        {settings ? (
          <NavList>
            <NavRow glyph="sleep" title="Sleep target" value={settings.sleepNeedS ? durationText(settings.sleepNeedS) : 'Set'} onPress={() => router.push('/sleep/target')} />
          </NavList>
        ) : null}
        <AgentAdding root="sleep_sessions" thing="a night of sleep" />
        {!sleep ? (
          <Skeleton width="100%" height={t.size.hypnogram * 3} />
        ) : !main ? (
          <Body tone="muted">No sleep recorded for this night</Body>
        ) : (
          <AgentRow root="sleep_sessions" id={main.id} radius={t.radius.lg}>
            <View style={{ gap: t.space.lg }}>
              <Card gap="md">
                {session && session.segments.some((s) => s.stage !== 'asleep') ? (
                  <Hypnogram segments={session.segments} width={cardWidth} startMin={main.metrics.startMin} endMin={main.metrics.endMin} />
                ) : null}
                {main.metrics.stages ? <StageBar stages={main.metrics.stages} /> : null}
                <MetricGrid metrics={main.metrics} onPick={define} />
              </Card>
              <VitalsPanel night={main} baselines={baselinesOf(sleep)} />
              <Section title="Tags">
                <TagChips tags={main.tags} onToggle={(tag, on) => toggleTag(main, tag, on)} />
              </Section>
              <Section title="Source">
                <NavRow plain="reading" title={source(main.sourceId)} detail={main.manual ? 'Entered by hand' : undefined} onPress={() => router.push({ pathname: '/sleep/log', params: { id: main.id } })} />
                {others.map((o) => (
                  <NavRow plain="reading"
                    key={o.id}
                    title={source(o.sourceId)}
                    detail={o.metrics.totalSleepS != null ? durationText(o.metrics.totalSleepS) : undefined}
                    endFilled
                    end={<Chip label="Use" onPress={() => prefer(o.sourceId)} />}
                  />
                ))}
              </Section>
            </View>
          </AgentRow>
        )}
        {checkin ? (
          <Section title="Check-in">
            <AgentRow root="sleep_checkins" id={day}>
              <NavRow badge="note" title={`Rested ${checkin.rested} of 5, quality ${checkin.quality} of 5`} detail={checkin.note || undefined} onPress={() => router.push('/sleep/checkin')} />
            </AgentRow>
          </Section>
        ) : null}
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
        {sleep ? <OverTime sleep={sleep} onTrends={() => router.push('/sleep/trends')} /> : null}
      </View>
    </Screen>
  );
}
