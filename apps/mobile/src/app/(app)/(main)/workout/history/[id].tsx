import { useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { useExerciseFacts } from '../../../../../features/exercises/catalog';
import { useProfile } from '../../../../../features/profile/data';
import { useTemplate } from '../../../../../features/templates/hooks';
import { saveTemplateFrom } from '../../../../../features/templates/fromWorkout';
import { lengthOf, headlineOf, supportingStats, workoutStats } from '../../../../../features/workout/format';
import { useWorkout } from '../../../../../features/workout/history';
import { useWorkoutActions } from '../../../../../features/workout/hooks';
import { MuscleSummary } from '../../../../../features/workout/MuscleSummary';
import { PlanCards, usePlanCards } from '../../../../../features/workout/PlanCards';
import { PlanEditorProvider, type PlanEditor } from '../../../../../features/workout/PlanContext';
import { workoutDate } from '../../../../../features/workout/WorkoutList';
import { useTransitionReady } from '../../../../../lib/useTransitionReady';
import { useTheme } from '../../../../../theme/ThemeProvider';
import { useUserScope } from '../../../../../user/UserScope';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAgentEditView } from '../../../../../data/useAgentEdits';
import { AgentEditScope, LiveMark } from '../../../../../ui/AgentEdit';
import { GhostButton } from '../../../../../ui/Button';
import { NavList, NavRow } from '../../../../../ui/NavRow';
import { PageHeader } from '../../../../../ui/PageHeader';
import { Screen } from '../../../../../ui/Screen';
import { Skeleton } from '../../../../../ui/Skeleton';
import { StatStrip } from '../../../../../ui/StatStrip';
import { Body, Display, Label } from '../../../../../ui/Text';
import type { Medal } from '@swole/shared';
import { rankAgainstLog } from '../../../../../features/performance/records';
import { RecordList, prCount } from '../../../../../features/performance/RecordList';
import { WorkoutSharing, useShareComposer } from '../../../../../features/social/WorkoutSharing';
import { waitLine } from '../../../../../features/live/waitLine';

/**
 * One finished workout (ADR 0023): every exercise and set in the same cards as the active
 * workout, read-only, opened. The template it came from links to its summary. Its records (ADR
 * 0024) are listed, and each medal-winning set wears its medal; tapping a done set shows how it
 * ranked against the workouts before it.
 */
export default function WorkoutDetail() {
  const t = useTheme();
  const ready = useTransitionReady();
  const { id } = useLocalSearchParams<{ id: string }>();
  const w = useWorkout(id);
  const { profile, units } = useProfile();
  const facts = useExerciseFacts();
  const from = useTemplate(w?.templateId);
  const { db, templates, library, agentEdits } = useUserScope();
  const insets = useSafeAreaInsets();
  // An agent's change to this workout shows where it lands (the cards carry their own marks).
  const agent = useAgentEditView(agentEdits, 'workout', id);
  const actions = useWorkoutActions();
  const [saved, setSaved] = useState<{ id: string; name: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const share = useShareComposer(w);
  const { openIds, toggle } = usePlanCards(() => w?.exercises.map((e) => e.id) ?? []);
  // Medals are the ones stored when it finished (records are events); the set detail is ranked
  // against the log now, after the screen has slid in (ADR 0003).
  const fallbackKg = profile.bodyMassKg;
  const ranks = useMemo(() => (w && ready ? rankAgainstLog(db, library, w, fallbackKg) : null), [w, ready, db, library, fallbackKg]);
  const view = useMemo<PlanEditor>(() => {
    const medals = new Map<string, Medal>();
    for (const r of w?.records ?? []) if (r.setId && (medals.get(r.setId) ?? 4) > r.rank) medals.set(r.setId, r.rank as Medal);
    return {
      mode: 'view',
      actions: null,
      medal: (setId: string) => medals.get(setId),
      ranks: ranks ? (setId: string) => ranks.sets.get(setId) : undefined,
      share: share && {
        exercise: (exerciseInstanceId: string) => share({ kind: 'exercise', exerciseInstanceId, setId: null }),
        set: (exerciseInstanceId: string, setId: string) => share({ kind: 'set', exerciseInstanceId, setId }),
      },
    };
  }, [w, ranks, share]);

  if (!w) {
    return (
      <Screen>
        <PageHeader eyebrow="Workout" title="Not found" sub="This workout is not on this phone." />
      </Screen>
    );
  }

  const stats = workoutStats(w, { facts, bodyMassKg: w.bodyMassKg ?? profile.bodyMassKg }, units);
  const head = headlineOf(stats);
  const saveAsTemplate = () => {
    try {
      const tpl = saveTemplateFrom({ db, templates, actions }, w.id, w, w.name, !w.templateId || from?.deleted || !from);
      setFailed(false);
      setSaved({ id: tpl.id, name: tpl.name });
    } catch (e) {
      console.warn('[templates] save from history failed:', e);
      setFailed(true);
    }
  };

  return (
    <AgentEditScope editing={agent.editing} shown={agent.shown} what="workout" inset={insets.top} style={{ flex: 1 }}>
      <Screen>
        <LiveMark path={['name', 'note', 'startedAt', 'endedAt']}>
          <PageHeader eyebrow={`${workoutDate(w.startedAt)} · ${lengthOf(w)}`} title={w.name} sub={w.note || undefined} />
        </LiveMark>

        {from ? (
          <View style={{ marginBottom: t.space.lg }}>
            <NavList>
              <NavRow
                label={from.deleted ? 'From a deleted template' : 'From template'}
                value={from.template.name}
                onPress={() => router.push({ pathname: '/workout/template/[id]', params: { id: from.template.id } })}
              />
            </NavList>
          </View>
        ) : null}

        {/* Totals follow the sets: a change to any set (each has its own mark below) changes them too. */}
        <LiveMark path={['exercises', 'bodyMassKg']}>
          <View style={{ gap: t.space.xs }}>
            <Label>{head.label}</Label>
            <Display size={32}>{head.text}</Display>
          </View>
          <StatStrip stats={supportingStats(stats)} />
        </LiveMark>

        {w.records.length ? (
          <LiveMark path="records" style={{ marginTop: t.space.lg, gap: t.space.sm }}>
            <Label>{prCount(w)}</Label>
            <RecordList workout={w} units={units} onOpen={(exerciseId) => router.push({ pathname: '/exercise/[id]', params: { id: exerciseId } })} />
          </LiveMark>
        ) : null}

        <View style={{ marginTop: t.space.lg, marginHorizontal: -t.space.lg }}>
          <PlanEditorProvider value={view}>
            <PlanCards exercises={w.exercises} units={units} openIds={openIds} onToggle={toggle} ready={ready} empty="No sets were logged." />
          </PlanEditorProvider>
        </View>

        <View style={{ marginTop: t.space.xl }}>
          {ready ? <MuscleSummary workout={w} bodyMassKg={w.bodyMassKg ?? profile.bodyMassKg} defaultOpen={false} /> : <Skeleton width="100%" height={44} />}
        </View>

        <View style={{ marginTop: t.space.xl }}>
          <WorkoutSharing workout={w} onShare={share} waitFor={agent.editing} />
        </View>

        {!from || from.deleted ? (
          <View style={{ marginTop: t.space.xl, gap: t.space.sm }}>
            {saved ? (
              <NavList>
                <NavRow label="Saved as a template" value={saved.name} onPress={() => router.push({ pathname: '/workout/template/[id]', params: { id: saved.id } })} />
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
      </Screen>
    </AgentEditScope>
  );
}
