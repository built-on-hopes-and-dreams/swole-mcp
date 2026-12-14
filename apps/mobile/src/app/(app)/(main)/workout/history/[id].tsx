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
import { GhostButton } from '../../../../../ui/Button';
import { NavList, NavRow } from '../../../../../ui/NavRow';
import { PageHeader } from '../../../../../ui/PageHeader';
import { Screen } from '../../../../../ui/Screen';
import { Skeleton } from '../../../../../ui/Skeleton';
import { StatStrip } from '../../../../../ui/StatStrip';
import { Body, Display, Label } from '../../../../../ui/Text';

/**
 * One finished workout (ADR 0023): every exercise and set in the same cards as the active
 * workout, read-only, opened. The template it came from links to its summary. Records (PRs) will
 * mark their sets through the card's mark column; the workout already keeps a `records` list.
 */
export default function WorkoutDetail() {
  const t = useTheme();
  const ready = useTransitionReady();
  const { id } = useLocalSearchParams<{ id: string }>();
  const w = useWorkout(id);
  const { profile, units } = useProfile();
  const facts = useExerciseFacts();
  const from = useTemplate(w?.templateId);
  const { db, templates } = useUserScope();
  const actions = useWorkoutActions();
  const [saved, setSaved] = useState<{ id: string; name: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const { openIds, toggle } = usePlanCards(() => w?.exercises.map((e) => e.id) ?? []);
  const records = w?.records;
  const view = useMemo<PlanEditor>(() => {
    const kinds = new Map((records ?? []).map((r) => [r.setId, r.kind]));
    return { mode: 'view', actions: null, mark: kinds.size ? (setId) => (kinds.has(setId) ? 'PR' : undefined) : undefined };
  }, [records]);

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
    <Screen>
      <PageHeader eyebrow={`${workoutDate(w.startedAt)} · ${lengthOf(w)}`} title={w.name} sub={w.note || undefined} />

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

      <View style={{ gap: t.space.xs }}>
        <Label>{head.label}</Label>
        <Display size={32}>{head.text}</Display>
      </View>
      <StatStrip stats={supportingStats(stats)} />

      <View style={{ marginTop: t.space.lg, marginHorizontal: -t.space.lg }}>
        <PlanEditorProvider value={view}>
          <PlanCards exercises={w.exercises} units={units} openIds={openIds} onToggle={toggle} ready={ready} empty="No sets were logged." />
        </PlanEditorProvider>
      </View>

      <View style={{ marginTop: t.space.xl }}>
        {ready ? <MuscleSummary workout={w} bodyMassKg={w.bodyMassKg ?? profile.bodyMassKg} defaultOpen={false} /> : <Skeleton width="100%" height={44} />}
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
              <GhostButton label={failed ? 'Try again' : 'Save as template'} glyph="plus" onPress={saveAsTemplate} />
            </>
          )}
        </View>
      ) : null}
    </Screen>
  );
}
