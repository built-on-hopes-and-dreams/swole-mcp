import { setCount } from '@swole/shared';
import { useMemo } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLiveMarkView } from '../../../../../data/useMarks';
import { AgentEditScope, LiveMark } from '../../../../../ui/AgentEdit';
import { TEMPLATE } from '../../../../../features/live/fields';
import { useProfile } from '../../../../../features/profile/data';
import { asPlanned, planSummary } from '../../../../../features/templates/format';
import { useTemplate, useTemplateWorkouts } from '../../../../../features/templates/hooks';
import { useOpenTemplateEditor } from '../../../../../features/templates/useOpenEditor';
import { useRunningWorkout, useWorkoutActions } from '../../../../../features/workout/hooks';
import { MuscleSummary } from '../../../../../features/workout/MuscleSummary';
import { PlanCards, usePlanCards } from '../../../../../features/workout/PlanCards';
import { PlanEditorProvider, type PlanEditor } from '../../../../../features/workout/PlanContext';
import { WorkoutList, workoutDate } from '../../../../../features/workout/WorkoutList';
import { useTransitionReady } from '../../../../../lib/useTransitionReady';
import { useUserScope } from '../../../../../user/UserScope';
import { useTheme } from '../../../../../theme/ThemeProvider';
import { GhostButton, PrimaryButton } from '../../../../../ui/Button';
import { useDialog } from '../../../../../ui/dialog/DialogHost';
import { pageEdge } from '../../../../../ui/page';
import { PageNote } from '../../../../../ui/PageNote';
import { useAnchoredPicker } from '../../../../../ui/picker/useAnchoredPicker';
import { notSaved } from '../../../../../ui/notice/notSaved';
import { Screen } from '../../../../../ui/Screen';
import { StatStrip } from '../../../../../ui/StatStrip';
import { Card } from '../../../../../ui/Card';
import { Body, Label } from '../../../../../ui/Text';

const VIEW: PlanEditor = { mode: 'view', plan: 'template', actions: null };

/**
 * A template's summary (ADR 0023): the plan in the same exercise cards as a workout, read-only,
 * what it trains, and the workouts done from it. Start, edit, duplicate, delete. A deleted
 * template still opens (workouts link to it) and can be brought back.
 */
export default function TemplateSummary() {
  const t = useTheme();
  const ready = useTransitionReady();
  const { id } = useLocalSearchParams<{ id: string }>();
  const found = useTemplate(id);
  const history = useTemplateWorkouts(id, 5);
  const { profile, units } = useProfile();
  const { templates, marks } = useUserScope();
  const agent = useLiveMarkView(marks, 'templates', id);
  const insets = useSafeAreaInsets();
  const actions = useWorkoutActions();
  const running = useRunningWorkout();
  const openEditor = useOpenTemplateEditor();
  const dialog = useDialog();
  const more = useAnchoredPicker();
  const { openIds, toggle } = usePlanCards(() => []);
  const planned = useMemo(() => (found ? asPlanned(found.template.exercises, found.template.updatedAt) : null), [found]);

  if (!found || !planned) {
    return (
      <Screen title="Template not found">
        <PageNote>This template is not on this phone. If you made it on another device, it arrives with the next sync.</PageNote>
      </Screen>
    );
  }
  const { template: tpl, deleted } = found;

  const start = () => {
    actions.start(tpl);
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
    <PrimaryButton label={running.templateId === tpl.id ? 'Resume workout' : `Resume ${running.name || 'workout'}`} onPress={() => router.push('/workout/active')} />
  ) : (
    <PrimaryButton label="Start workout" onPress={start} />
  );

  return (
    <AgentEditScope editing={agent.editing} shown={agent.shown} what="template" inset={insets.top} style={{ flex: 1 }}>
      <Screen title={tpl.name} mark={TEMPLATE.name} footer={footer}>
        <LiveMark field={TEMPLATE.note}>
          <PageNote>{[deleted ? 'Deleted template' : '', tpl.note].filter(Boolean).join(' · ')}</PageNote>
        </LiveMark>
        <Card>
        <StatStrip
          stats={[
            { label: 'Exercises', value: String(tpl.exercises.length) },
            { label: 'Sets', value: String(tpl.exercises.reduce((n, e) => n + setCount(e.sets), 0)) },
            { label: 'Last done', value: history[0] ? workoutDate(history[0].startedAt) : 'Never' },
          ]}
        />
        </Card>
        {deleted ? null : (
          <View style={{ flexDirection: 'row', gap: t.space.sm, marginTop: t.space.md }}>
            <GhostButton label="Edit" glyph="note" onPress={() => void openEditor(tpl.id)} style={{ flex: 1 }} />
            <View ref={more.ref} collapsable={false} style={{ flex: 1 }}>
              <GhostButton
                label="More"
                glyph="more"
                onPress={() =>
                  more.open<'duplicate' | 'delete'>({
                    label: 'Template',
                    options: [
                      { value: 'duplicate', label: 'Duplicate' },
                      { value: 'delete', label: 'Delete' },
                    ],
                    tone: { delete: 'danger' },
                    onSelect: (v) => (v === 'delete' ? void remove() : duplicate()),
                  })
                }
              />
            </View>
          </View>
        )}

        {/* Overview before the detail, as in a workout: the box sits high, never half under the Start bar. */}
        <View style={{ marginTop: t.space.xl }}>
          <MuscleSummary workout={planned} bodyMassKg={profile.bodyMassKg} defaultOpen={false} title="Muscles it trains" ready={ready} />
        </View>

        <View style={{ marginTop: t.space.xl, gap: t.space.sm }}>
          <Label>{planSummary(tpl.exercises)}</Label>
          {/* Cards run edge to edge, like in a workout. */}
          <View style={{ marginHorizontal: -pageEdge(t) }}>
            <PlanEditorProvider value={VIEW}>
              <PlanCards exercises={tpl.exercises} units={units} openIds={openIds} onToggle={toggle} ready={ready} empty="This template has no exercises." />
            </PlanEditorProvider>
          </View>
        </View>

        <View style={{ marginTop: t.space.xl, gap: t.space.sm }}>
          <Label>Done from this template</Label>
          {history.length === 0 ? <Body tone="muted">Not yet. Workouts you start from it show here.</Body> : <WorkoutList workouts={history} />}
        </View>
      </Screen>
    </AgentEditScope>
  );
}
