import { useMemo } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLiveMarkView } from '../../../../data/useMarks';
import { AgentEditScope, LiveMark } from '../../../../ui/AgentEdit';
import { useRoutine } from '../../../../features/routines/hooks';
import { dayLabel, STATUS_TEXT, templateName } from '../../../../features/routines/format';
import { reminderLabel, todayHere, WEEKDAY_SHORT } from '../../../../features/routines/form';
import { useStartRoutineWorkout } from '../../../../features/routines/useStart';
import { useTemplates } from '../../../../features/templates/hooks';
import { useRunningWorkout } from '../../../../features/workout/hooks';
import { useUserScope } from '../../../../user/UserScope';
import { useTheme } from '../../../../theme/ThemeProvider';
import { GhostButton, PrimaryButton } from '../../../../ui/Button';
import { useDialog } from '../../../../ui/dialog/DialogHost';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { PageNote } from '../../../../ui/PageNote';
import { useAnchoredPicker } from '../../../../ui/picker/useAnchoredPicker';
import { Screen } from '../../../../ui/Screen';
import { StatStrip } from '../../../../ui/StatStrip';
import { Card } from '../../../../ui/Card';
import { Heading, Section } from '../../../../ui/Section';
import { Body } from '../../../../ui/Text';

const PAST_SHOWN = 6;
const AHEAD_SHOWN = 8;
const POLICY_TEXT = { skip: 'Missed workouts are skipped', carry: 'A missed workout moves to your next training day', 'carry-extend': 'A missed workout moves on, and the end date moves with it' } as const;

/**
 * A routine (ADR 0025): what's next with Start, how it's going, the days around today, and what
 * it does with a missed day. Edit, end, delete; a deleted one still opens and can come back.
 */
export default function RoutineOverviewScreen() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const found = useRoutine(id);
  const templates = useTemplates();
  const names = useMemo(() => new Map(templates.map((r) => [r.template.id, r.template.name])), [templates]);
  const { routines, marks } = useUserScope();
  const agent = useLiveMarkView(marks, 'routines', id);
  const insets = useSafeAreaInsets();
  const running = useRunningWorkout();
  const startWorkout = useStartRoutineWorkout();
  const dialog = useDialog();
  const more = useAnchoredPicker();

  if (!found) {
    return (
      <Screen title="Routine not found">
        <PageNote>This routine is not on this phone. If you made it on another device, it arrives with the next sync.</PageNote>
      </Screen>
    );
  }
  const { routine: r, overview: o, deleted } = found;
  const today = todayHere();
  const past = o.days.filter((d) => d.date < today || d.status === 'done' || d.status === 'missed' || d.status === 'skipped').slice(-PAST_SHOWN);
  const ahead = o.days.filter((d) => d.status === 'due' || d.status === 'upcoming').slice(0, AHEAD_SHOWN);
  const next = o.next;
  const nextMissing = next ? !names.has(next.templateId) : false;
  const schedule =
    r.schedule.kind === 'weekly'
      ? Object.keys(r.schedule.days).map((d) => WEEKDAY_SHORT[d as keyof typeof WEEKDAY_SHORT]).join(' · ')
      : `${r.schedule.days.map((d) => WEEKDAY_SHORT[d]).join(' · ')} · ${r.schedule.sequence.length} in turn`;

  const end = async () => {
    const yes = await dialog.confirm({
      title: `End ${r.name}?`,
      message: 'Nothing is planned after today and its reminders stop. What you did stays.',
      confirmLabel: 'End routine',
      tone: 'danger',
    });
    if (yes) routines.end(r.id);
  };
  const remove = async () => {
    const yes = await dialog.confirm({
      title: `Delete ${r.name}?`,
      message: 'It leaves your routines and its reminders stop. Workouts done for it keep their history.',
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (yes) routines.remove(r.id);
  };

  const footer = deleted ? (
    <PrimaryButton label="Restore routine" onPress={() => routines.restore(r.id)} />
  ) : !next ? null : running ? (
    <View style={{ gap: t.space.sm }}>
      <Body tone="muted">
        {running.routineId === r.id ? 'You are training this routine now.' : `${running.name || 'A workout'} is running. Finish it to start this one.`}
      </Body>
      <PrimaryButton label="Resume workout" onPress={() => router.push('/workout/active')} />
    </View>
  ) : nextMissing ? (
    <Body tone="muted">The template for this day was deleted. Edit the routine to pick another.</Body>
  ) : (
    <PrimaryButton
      label={`${next.status === 'due' ? 'Start' : 'Start early:'} ${templateName(names, next.templateId)}`}
      onPress={() => startWorkout({ routineId: r.id, occurrence: next.occurrence!, templateId: next.templateId })}
    />
  );

  const rows = (days: typeof past) => (
    <NavList>
      {days.map((d, i) => (
        <NavRow
          key={`${d.date}-${i}`}
          detail={`${dayLabel(d.date, today)} · ${STATUS_TEXT[d.status]}`}
          title={templateName(names, d.templateId)}
          tone={d.status === 'missed' ? 'danger' : 'ink'}
          onPress={() => router.push({ pathname: '/workout/template/[id]', params: { id: d.templateId } })}
        />
      ))}
    </NavList>
  );

  const eyebrow = deleted ? 'Deleted routine' : r.endedAt ? 'Ended routine' : o.state === 'finished' ? 'Finished routine' : 'Routine';
  return (
    <AgentEditScope editing={agent.editing} shown={agent.shown} what="routine" inset={insets.top} style={{ flex: 1 }}>
      <Screen title={r.name} mark={{ tbl: 'routines', col: 'name' }} footer={footer}>
        <LiveMark field={[{ tbl: 'routines', col: 'note' }, { tbl: 'routines', col: 'schedule_kind' }, { tbl: 'routine_weekly_days' }, { tbl: 'routine_rotation_days' }, { tbl: 'routine_rotation_steps' }]}>
          <PageNote>{[eyebrow === 'Routine' ? '' : eyebrow, r.note || schedule].filter(Boolean).join(' · ')}</PageNote>
        </LiveMark>
        <LiveMark field={[{ tbl: 'routine_history' }, { tbl: 'routines', col: 'ended_at' }]}>
          <Card>
          <StatStrip
            stats={[
              { label: 'Done', value: String(o.counts.done) },
              { label: 'Missed', value: String(o.counts.missed + o.counts.skipped) },
              { label: 'To go', value: r.endDate || r.endedAt ? String(o.counts.ahead) : 'Open' },
            ]}
          />
          </Card>
        </LiveMark>
        {deleted ? null : (
          <View style={{ flexDirection: 'row', gap: t.space.sm, marginTop: t.space.md }}>
            <GhostButton label="Edit" glyph="note" onPress={() => router.push({ pathname: '/routine/edit', params: { id: r.id } })} style={{ flex: 1 }} />
            <View ref={more.ref} collapsable={false} style={{ flex: 1 }}>
              <GhostButton
                label="More"
                glyph="more"
                onPress={() =>
                  more.open<'end' | 'delete'>({
                    label: 'Routine',
                    options: r.endedAt ? [{ value: 'delete', label: 'Delete' }] : [{ value: 'end', label: 'End today' }, { value: 'delete', label: 'Delete' }],
                    tone: { delete: 'danger', end: 'danger' },
                    onSelect: (v) => void (v === 'delete' ? remove() : end()),
                  })
                }
              />
            </View>
          </View>
        )}

        {ahead.length > 0 ? (
          <View style={{ marginTop: t.space.lg, gap: t.space.sm }}>
            <Heading title="Coming up" />
            {rows(ahead)}
          </View>
        ) : null}
        {past.length > 0 ? (
          <View style={{ marginTop: t.space.lg, gap: t.space.sm }}>
            <Heading title="So far" />
            {rows(past)}
          </View>
        ) : null}

        <LiveMark field={[{ tbl: 'routines', col: 'start_date' }, { tbl: 'routines', col: 'end_date' }, { tbl: 'routines', col: 'missed_policy' }, { tbl: 'routines', col: 'reminder_time' }]} style={{ marginTop: t.space.lg }}>
          <Section title="Schedule">
            <Detail label="Starts" value={dayLabel(r.startDate, today)} />
            <Detail label="Ends" value={r.endDate ? dayLabel(r.endDate, today) : 'Open'} />
            <Detail label="Missed workout" value={POLICY_TEXT[r.missedPolicy]} />
            <Detail label="Reminder" value={r.reminder ? reminderLabel(r.reminder.time) : 'None'} />
          </Section>
        </LiveMark>
      </Screen>
    </AgentEditScope>
  );
}

const Detail = ({ label, value }: { label: string; value: string }) => <NavRow title={label} end={<Body tone="muted">{value}</Body>} />;
