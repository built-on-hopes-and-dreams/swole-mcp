import { EditAndMore } from '../../../../../ui/EditAndMore';
import { LivePage } from '../../../../../features/live/LivePage';
import { useMemo } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { useLiveMarkView } from '../../../../../data/useMarks';
import { LiveMark } from '../../../../../ui/AgentEdit';
import { TEMPLATE } from '../../../../../features/live/fields';
import { useProfile } from '../../../../../features/profile/data';
import { asPlanned, planSummary } from '../../../../../features/templates/format';
import { useTemplate, useTemplateWorkouts } from '../../../../../features/templates/hooks';
import { useOpenTemplateEditor } from '../../../../../features/templates/useOpenEditor';
import { useTodaysPlan } from '../../../../../features/workout/preview';
import { dayLabel } from '../../../../../features/routines/format';
import { useRoutine } from '../../../../../features/routines/hooks';
import { useRunningWorkout, useWorkoutActions } from '../../../../../features/workout/hooks';
import { MuscleSummary } from '../../../../../features/workout/MuscleSummary';
import { PlanCards, usePlanCards } from '../../../../../features/workout/PlanCards';
import { PlanEditorProvider, type PlanEditor } from '../../../../../features/workout/PlanContext';
import { WorkoutList } from '../../../../../features/workout/WorkoutList';
import { useTransitionReady } from '../../../../../lib/useTransitionReady';
import { useUserScope } from '../../../../../user/UserScope';
import { useTheme } from '../../../../../theme/ThemeProvider';
import { PrimaryButton } from '../../../../../ui/Button';
import { useDialog } from '../../../../../ui/dialog/DialogHost';
import { pageEdge } from '../../../../../ui/page';
import { PageNote } from '../../../../../ui/PageNote';
import { notSaved } from '../../../../../ui/notice/notSaved';
import { Screen } from '../../../../../ui/Screen';
import { Heading } from '../../../../../ui/Section';
import { Body } from '../../../../../ui/Text';
import { dayDate } from '../../../../../lib/dates';

const VIEW: PlanEditor = { mode: 'view', plan: 'template', actions: null, brief: true };

/**
 * A template's page (ADR 0023), and the look before every workout with exercises (ADR 0098): each exercise with the
 * sets it will have today, its rule's targets worked out, then what it trains and the workouts done from it. Start is
 * here and nowhere else; opened for a routine's planned workout (`routine`, `occurrence`), it counts for it. Edit,
 * duplicate, delete. A deleted template still opens (workouts link to it) and can be brought back.
 */
export default function TemplateSummary() {
  const t = useTheme();
  const ready = useTransitionReady();
  const { id, routine: routineId, occurrence } = useLocalSearchParams<{ id: string; routine?: string; occurrence?: string }>();
  const found = useTemplate(id);
  const history = useTemplateWorkouts(id, 5);
  const { profile, units } = useProfile();
  const { templates, marks } = useUserScope();
  const agent = useLiveMarkView(marks, 'templates', id);
  const actions = useWorkoutActions();
  const running = useRunningWorkout();
  const openEditor = useOpenTemplateEditor();
  const dialog = useDialog();
  const { openIds, toggle } = usePlanCards(() => []);
  const routine = useRoutine(routineId ?? null);
  const plan = useTodaysPlan(found?.template ?? null, ready);
  const planned = useMemo(() => asPlanned(plan, new Date(0).toISOString()), [plan]);

  if (!found) {
    return (
      <Screen title="Template not found">
        <PageNote>This template isn't on this phone. If you just made it on another device, look again in a moment.</PageNote>
      </Screen>
    );
  }
  const { template: tpl, deleted } = found;

  // The planned workout it was opened for, while that is still to do: moved, done or dropped since, it is a workout of its own.
  const due = routine && !routine.deleted ? routine.overview.days.find((d) => d.occurrence !== null && String(d.occurrence) === occurrence && d.templateId === tpl.id) : undefined;

  const start = () => {
    actions.start(tpl, due ? { routineId: routine!.routine.id, occurrence: due.occurrence! } : null);
    router.dismissTo('/');
    router.push('/workout/active');
  };
  const remove = async () => {
    // A routine that plans it can't start those days once it goes: said before the user decides.
    const routines = await templates.usedBy(tpl.id).catch((e: unknown) => (notSaved('deleting a template', e), null));
    if (!routines) return;
    const planned = routines.length
      ? ` ${routines.length === 1 ? `The routine ${routines[0]} plans it` : `The routines ${routines.join(', ')} plan it`}: those days can't be started until you change ${routines.length === 1 ? 'it' : 'them'}.`
      : '';
    const yes = await dialog.confirm({
      title: `Delete ${tpl.name}?`,
      message: `It leaves your templates. Workouts done from it keep their history and still link here.${planned}`,
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (yes) templates.remove(tpl.id);
  };
  const duplicate = async () => {
    const copy = await templates.duplicate(tpl.id).catch((e: unknown) => (notSaved('a copy of a template', e), null));
    if (copy) router.push({ pathname: '/workout/template/[id]', params: { id: copy } });
  };

  const footer = deleted ? (
    <PrimaryButton label="Restore template" onPress={() => templates.restore(tpl.id)} />
  ) : running ? (
    <PrimaryButton glyph="play" label={running.templateId === tpl.id ? 'Resume workout' : `Resume ${running.name || 'workout'}`} onPress={() => router.push('/workout/active')} />
  ) : (
    <PrimaryButton glyph="dumbbell" label="Start workout" onPress={start} />
  );

  return (
    <LivePage agent={agent} what="template" title={tpl.name} mark={TEMPLATE.name} footer={footer}>
        <LiveMark field={TEMPLATE.note}>
          <PageNote>{[deleted ? 'Deleted template' : '', due ? `${routine!.routine.name} · ${dayLabel(due.date)}` : '', planSummary(plan), history[0] ? `last ${dayDate(history[0].startedAt)}` : ''].filter(Boolean).join(' · ')}</PageNote>
          {tpl.note ? <Body tone="muted" style={{ paddingHorizontal: t.space.md }}>{tpl.note}</Body> : null}
        </LiveMark>
        {deleted ? null : (
          <EditAndMore<'duplicate' | 'delete'>
            onEdit={() => void openEditor(tpl.id)}
            label="Template"
            options={[
              { value: 'duplicate', label: 'Duplicate' },
              { value: 'delete', label: 'Delete' },
            ]}
            tone={{ delete: 'danger' }}
            onSelect={(v) => void (v === 'delete' ? remove() : duplicate())}
          />
        )}

        {/* What will be done, first: cards run edge to edge, like in a workout. */}
        <View style={{ marginTop: t.space.lg, marginHorizontal: -pageEdge(t) }}>
          <PlanEditorProvider value={VIEW}>
            <PlanCards exercises={plan} units={units} openIds={openIds} onToggle={toggle} ready={ready} empty="This template has no exercises." />
          </PlanEditorProvider>
        </View>

        <View style={{ marginTop: t.space.xl }}>
          <MuscleSummary workout={planned} bodyMassKg={profile.bodyMassKg} defaultOpen={false} title="Muscles it trains" ready={ready} />
        </View>

        {history.length ? <View style={{ marginTop: t.space.xl, gap: t.space.sm }}>
          <Heading title="Done from this template" />
          <WorkoutList workouts={history} />
        </View> : null}
    </LivePage>
  );
}
