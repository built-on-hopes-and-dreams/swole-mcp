import * as Crypto from 'expo-crypto';
import { router } from 'expo-router';
import { useMemo } from 'react';
import { View } from 'react-native';
import { useExercises, useExerciseStats, useFavorites } from '../../../../features/exercises/catalog';
import { NewTile, Shelf, useShelfWidths } from '../../../../features/library/Shelf';
import { ExerciseTile, RoutineTile, TemplateTile } from '../../../../features/library/tiles';
import { shelfExercises } from '../../../../features/library/picks';
import { AgentAdding } from '../../../../features/live/AgentAdding';
import { AgentRow } from '../../../../features/live/AgentRow';
import { nextLabel } from '../../../../features/routines/format';
import { useRoutines } from '../../../../features/routines/hooks';
import { useTemplateEditor, useTemplates } from '../../../../features/templates/hooks';
import { STARTERS, starterSeed } from '../../../../features/templates/starters';
import { useOpenTemplateEditor } from '../../../../features/templates/useOpenEditor';
import { useWorkoutCount } from '../../../../features/workout/history';
import { useTheme } from '../../../../theme/ThemeProvider';
import { NavList, NavRow } from '../../../../ui/NavRow';
import { Screen } from '../../../../ui/Screen';
import { TabHeader } from '../../../../ui/TabHeader';
import { TabBody } from '../../../../ui/TabSkeleton';

/** How many exercises the shelf shows before See all. */
const EXERCISE_SHELF = 12;

/**
 * Everything you train from (ADR 0040): three shelves, Exercises, Templates and Routines, each a
 * row of cards that scrolls sideways with See all for the full list. A card opens what it shows;
 * the last card of each shelf makes a new one. The rows follow the local store, so a change an
 * agent makes through MCP lands on its card (which glows with what it did) as soon as it syncs.
 * Finished workouts stay one tap away under the shelves.
 */
export default function Library() {
  return (
    <Screen>
      <TabHeader title="Library" />
      <TabBody tab="library">
        <Shelves />
      </TabBody>
    </Screen>
  );
}

/** The three shelves and the finished workouts. */
function Shelves() {
  const t = useTheme();
  const w = useShelfWidths();
  const all = useExercises();
  const favorites = useFavorites();
  const stats = useExerciseStats();
  const templates = useTemplates();
  const draft = useTemplateEditor((s) => (s.dirty ? s.draft : null));
  const openEditor = useOpenTemplateEditor();
  const routines = useRoutines();
  const workouts = useWorkoutCount();

  const exercises = useMemo(() => shelfExercises(all, favorites, stats, EXERCISE_SHELF), [all, favorites, stats]);
  const names = useMemo(() => new Map(templates.map((r) => [r.template.id, r.template.name])), [templates]);
  const going = routines.filter((r) => r.overview.state !== 'finished');
  const ordered = [...going, ...routines.filter((r) => r.overview.state === 'finished')];

  const live = all.filter((e) => !e.deleted);
  const yours = live.filter((e) => e.custom).length;
  const exerciseCount = [`${live.length} exercises`, favorites.size ? `${favorites.size} favourites` : null, yours ? `${yours} yours` : null].filter(Boolean).join(' · ');

  return (
    <View style={{ gap: t.space.xl }}>
      <Shelf glyph="dumbbell" title="Exercises" count={exerciseCount} onSeeAll={() => router.push('/library/exercises')} adding={<AgentAdding entity="exercise" thing="an exercise" />}>
        {exercises.map((e) => (
          <AgentRow key={e.id} entity="exercise" id={e.custom ? e.id : null} style={{ flexDirection: 'row' }} radius={t.radius.md}>
            <ExerciseTile
              exercise={e}
              stats={stats.get(e.id)}
              favorite={favorites.has(e.id)}
              width={w.small}
              onPress={() => router.push({ pathname: '/exercise/[id]', params: { id: e.id } })}
            />
          </AgentRow>
        ))}
        <NewTile width={w.small} label="New exercise" line="Your own move, your columns" onPress={() => router.push('/exercise/edit')} />
      </Shelf>

      <Shelf
        glyph="template"
        title="Templates"
        count={templates.length ? `${templates.length} ${templates.length === 1 ? 'plan' : 'plans'} to start in one tap` : 'Save a plan, start it in one tap'}
        onSeeAll={() => router.push('/library/templates')}
        adding={<AgentAdding entity="template" thing="a template" />}
      >
        {draft ? <TemplateTile template={draft} lastUsed={null} draft width={w.wide} onPress={() => router.push('/workout/template/edit')} /> : null}
        {templates.map(({ template: tpl, lastUsed }) => (
          <AgentRow key={tpl.id} entity="template" id={tpl.id} style={{ flexDirection: 'row' }} radius={t.radius.md}>
            <TemplateTile template={tpl} lastUsed={lastUsed} width={w.wide} onPress={() => router.push({ pathname: '/workout/template/[id]', params: { id: tpl.id } })} />
          </AgentRow>
        ))}
        {templates.length === 0
          ? STARTERS.map((s) => (
              <TemplateTile key={s.key} template={{ name: s.name, exercises: s.exercises }} lastUsed={null} width={w.wide} onPress={() => void openEditor(null, starterSeed(s, Crypto.randomUUID))} />
            ))
          : null}
        <NewTile width={w.small} label="New template" line="Plan it once" onPress={() => void openEditor(null)} />
      </Shelf>

      <Shelf
        glyph="calendar"
        title="Routines"
        count={going.length ? `${going.length} on the go` : 'A week of templates, planned'}
        onSeeAll={() => router.push('/library/routines')}
        adding={<AgentAdding entity="routine" thing="a routine" />}
      >
        {ordered.map(({ routine, overview }) => (
          <AgentRow key={routine.id} entity="routine" id={routine.id} style={{ flexDirection: 'row' }} radius={t.radius.md}>
            <RoutineTile name={routine.name} overview={overview} next={nextLabel(overview, names)} width={w.wide} onPress={() => router.push({ pathname: '/routine/[id]', params: { id: routine.id } })} />
          </AgentRow>
        ))}
        {templates.length === 0 ? (
          <NewTile width={w.wide} label="Save a template first" line="A routine plans your templates over the weeks" onPress={() => router.push('/library/templates')} />
        ) : (
          <NewTile width={w.small} label="New routine" line="Plan your weeks" onPress={() => router.push('/routine/edit')} />
        )}
      </Shelf>

      <NavList>
        <NavRow label="Finished workouts" value={workouts ? `${workouts} finished` : 'Your finished workouts'} onPress={() => router.push('/library/workouts')} />
      </NavList>
    </View>
  );
}
