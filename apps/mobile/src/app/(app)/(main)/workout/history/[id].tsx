import { LivePage } from '../../../../../features/live/LivePage';
import { WorkoutMediaBlock } from '../../../../../features/media/AddMedia';
import { useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { useStatBasis } from '../../../../../features/exercises/catalog';
import { useProfile } from '../../../../../features/profile/data';
import { useTemplate } from '../../../../../features/templates/hooks';
import { saveTemplateFrom } from '../../../../../features/templates/fromWorkout';
import { statContextOf, lengthOf, headlineOf, supportingStats, workoutStats } from '../../../../../features/workout/format';
import { useWorkout } from '../../../../../features/workout/history';
import { useWorkoutActions } from '../../../../../features/workout/hooks';
import { MuscleSummary } from '../../../../../features/workout/MuscleSummary';
import { FuelStrip } from '../../../../../features/workout/FuelStrip';
import { PlanCards, usePlanCards } from '../../../../../features/workout/PlanCards';
import { PlanEditorProvider, type PlanEditor } from '../../../../../features/workout/PlanContext';
import { useTransitionReady } from '../../../../../lib/useTransitionReady';
import { useTheme } from '../../../../../theme/ThemeProvider';
import { useUserScope } from '../../../../../user/UserScope';
import { useLiveMarkView } from '../../../../../data/useMarks';
import { LiveMark } from '../../../../../ui/AgentEdit';
import { WORKOUT, planFields } from '../../../../../features/live/fields';
import { GhostButton } from '../../../../../ui/Button';
import { NavList, NavRow } from '../../../../../ui/NavRow';
import { pageEdge } from '../../../../../ui/page';
import { PageNote } from '../../../../../ui/PageNote';
import { Screen } from '../../../../../ui/Screen';
import { StatStrip } from '../../../../../ui/StatStrip';
import { Card } from '../../../../../ui/Card';
import { Heading } from '../../../../../ui/Section';
import { Body, Figure, Label } from '../../../../../ui/Text';
import type { Reveal } from '../../../../../features/workout/PlanCard';
import { setMedals } from '../../../../../features/performance/present';
import { rankAgainstLog } from '../../../../../features/performance/records';
import { RecordList, prCount } from '../../../../../features/performance/RecordList';
import { WorkoutSharing, useShareComposer } from '../../../../../features/social/WorkoutSharing';
import { waitLine } from '../../../../../features/live/waitLine';
import { dayDate } from '../../../../../lib/dates';

/**
 * One finished workout (ADR 0023): every exercise and set in the same cards as the active
 * workout, read-only, opened. The template it came from links to its summary. Its records (ADR
 * 0024) are listed, and each medal-winning set wears its medal; tapping a done set shows how it
 * ranked against the workouts before it.
 */
export default function WorkoutDetail() {
  const t = useTheme();
  const ready = useTransitionReady();
  // `at`: the exercise of it the page opens at.
  const { id, at } = useLocalSearchParams<{ id: string; at?: string }>();
  const w = useWorkout(id);
  const { profile, units } = useProfile();
  const basis = useStatBasis();
  const from = useTemplate(w?.templateId);
  const { engine, templates, library, marks } = useUserScope();
  // An agent's change to this workout shows where it lands (the cards carry their own marks).
  const agent = useLiveMarkView(marks, 'workouts', id);
  const actions = useWorkoutActions();
  const [saved, setSaved] = useState<{ id: string; name: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const share = useShareComposer(w);
  const { openIds, toggle } = usePlanCards(() => w?.exercises.map((e) => e.id) ?? []);
  const reveal = useMemo<Reveal | undefined>(() => (at ? { ids: [at], first: true } : undefined), [at]);
  // Medals are the ones stored when it finished (records are events); the set detail is ranked
  // against the log now, after the screen has slid in (ADR 0003).
  const fallbackKg = profile.bodyMassKg;
  const ranks = useMemo(() => (w && ready ? rankAgainstLog(engine, library, w, fallbackKg) : null), [w, ready, engine, library, fallbackKg]);
  const view = useMemo<PlanEditor>(() => {
    const medals = setMedals(w?.records ?? []);
    return {
      mode: 'view',
      plan: 'workout',
      actions: null,
      media: w ? { engine, workoutId: w.id } : undefined,
      records: w?.records,
      medal: (setId: string) => medals.get(setId),
      ranks: ranks ? (setId: string) => ranks.sets.get(setId) : undefined,
      share: share && {
        exercise: (exerciseInstanceId: string) => share({ kind: 'exercise', exerciseInstanceId, setId: null }),
        set: (exerciseInstanceId: string, setId: string) => share({ kind: 'set', exerciseInstanceId, setId }),
      },
    };
  }, [w, ranks, share, engine]);

  if (!w) {
    return (
      <Screen title="Workout not found">
        <PageNote>This workout is not on this phone.</PageNote>
      </Screen>
    );
  }

  const stats = workoutStats(w, statContextOf(basis, profile.bodyMassKg)(w), units);
  const head = headlineOf(stats);
  const saveAsTemplate = async () => {
    try {
      const tpl = await saveTemplateFrom({ templates, actions }, w.id, w, w.name, !w.templateId || from?.deleted || !from);
      setFailed(false);
      setSaved({ id: tpl.id, name: tpl.name });
    } catch (e) {
      console.warn('[templates] save from history failed:', e);
      setFailed(true);
    }
  };

  return (
    <LivePage agent={agent} what="workout" title={w.name} mark={WORKOUT.name}>
        <LiveMark field={[WORKOUT.note, WORKOUT.startedAt, WORKOUT.endedAt]}>
          <PageNote>{[`${dayDate(w.startedAt)} · ${lengthOf(w)}`, w.note].filter(Boolean).join('\n')}</PageNote>
        </LiveMark>

        {from ? (
          <View style={{ marginBottom: t.space.lg }}>
            <NavList>
              <NavRow
                badge="template" detail={from.deleted ? 'From a deleted template' : 'From template'}
                title={from.template.name}
                onPress={() => router.push({ pathname: '/workout/template/[id]', params: { id: from.template.id } })}
              />
            </NavList>
          </View>
        ) : null}

        {/* Totals follow the sets: a change to any set (each has its own mark below) changes them too. */}
        <LiveMark field={[...planFields('workout').exercises, WORKOUT.bodyMassKg]}>
          <Card>
            <Label>{head.label}</Label>
            <Figure size={t.type.hero}>{head.text}</Figure>
            <StatStrip stats={supportingStats(stats)} />
          </Card>
        </LiveMark>

        <View style={{ marginTop: t.space.lg }}>
          <WorkoutMediaBlock engine={engine} workoutId={w.id} all bleed={pageEdge(t)} />
        </View>

        {w.records.length ? (
          <LiveMark field={WORKOUT.records} style={{ marginTop: t.space.lg, gap: t.space.sm }}>
            <Heading title={prCount(w)} />
            <RecordList workout={w} units={units} onOpen={(exerciseId) => router.push({ pathname: '/exercise/[id]', params: { id: exerciseId } })} />
          </LiveMark>
        ) : null}

        <View style={{ marginTop: t.space.lg, marginHorizontal: -pageEdge(t) }}>
          <PlanEditorProvider value={view}>
            <PlanCards exercises={w.exercises} units={units} openIds={openIds} onToggle={toggle} ready={ready} reveal={reveal} empty="No sets were logged." />
          </PlanEditorProvider>
        </View>

        <View style={{ marginTop: t.space.xl }}>
          <MuscleSummary workout={w} bodyMassKg={w.bodyMassKg ?? profile.bodyMassKg} defaultOpen={false} ready={ready} />
        </View>

        <LiveMark field={[WORKOUT.startedAt, WORKOUT.endedAt]} style={{ marginTop: t.space.xl }}>
          {w.endedAt ? <FuelStrip startedAt={w.startedAt} endedAt={w.endedAt} units={units} /> : null}
        </LiveMark>

        <View style={{ marginTop: t.space.xl }}>
          <WorkoutSharing workout={w} onShare={share} waitFor={agent.editing} />
        </View>

        {!from || from.deleted ? (
          <View style={{ marginTop: t.space.xl, gap: t.space.sm }}>
            {saved ? (
              <NavList>
                <NavRow badge="template" detail="Saved as a template" title={saved.name} onPress={() => router.push({ pathname: '/workout/template/[id]', params: { id: saved.id } })} />
              </NavList>
            ) : (
              <>
                <Body tone={failed ? 'danger' : 'muted'}>
                  {failed ? "Couldn't save the template. Nothing was changed." : 'Do this one again in one tap: keep it as a template.'}
                </Body>
                <GhostButton label={failed ? 'Try again' : 'Save as template'} glyph="plus" disabled={!!agent.editing} onPress={saveAsTemplate} />
                {agent.editing ? <Label>{waitLine(agent.editing)}</Label> : null}
              </>
            )}
          </View>
        ) : null}
    </LivePage>
  );
}
