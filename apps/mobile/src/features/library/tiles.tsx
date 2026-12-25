import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import { bestMedal, recordAchievements, type ExerciseSummary, type RoutineOverview, type Workout, type WorkoutExercise } from '@swole/shared';
import { env } from '../../lib/env';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { ProgressBar } from '../../ui/ProgressBar';
import { Body, Label } from '../../ui/Text';
import { exerciseImageUrl } from '../exercises/images';
import { AgentField } from '../live/AgentField';
import type { LibraryExercise } from '../exercises/library';
import { exerciseLine, historyLine } from '../exercises/present';
import { exerciseNames, planSummary } from '../templates/format';
import { workoutDate } from '../workout/WorkoutList';
import { headlineOf, lengthOf, workoutStats } from '../workout/format';
import { useStatBasis } from '../exercises/catalog';
import { useProfile } from '../profile/data';
import { Medal, MEDAL_NAMES } from '../../ui/Medal';
import { Tile } from './Shelf';

/**
 * An exercise on the Library shelf: its catalogue photo over a plate of its kind (an exercise of
 * your own has no photo, and the plate shows while a photo loads or offline), the name, what it
 * uses and works, and your last session with it. A star marks a favourite.
 */
export function ExerciseTile({ exercise: e, stats, favorite, width, onPress }: { exercise: LibraryExercise; stats: ExerciseSummary | undefined; favorite: boolean; width: number; onPress: () => void }) {
  const t = useTheme();
  const url = exerciseImageUrl(e.imagePath, env.supabaseUrl);
  const history = historyLine(stats);
  const art = Math.round(width * 0.72);
  return (
    <Tile width={width} onPress={onPress} accessibilityLabel={[e.name, exerciseLine(e), history, favorite ? 'Favourite' : null].filter(Boolean).join(', ')}>
      <View style={{ height: art, backgroundColor: t.colors.raised, alignItems: 'center', justifyContent: 'center' }}>
        <Glyph name="dumbbell" size={art / 3} color={t.colors.edge} />
        {url ? <Image source={url} cachePolicy="memory-disk" contentFit="cover" transition={t.motion.base} style={StyleSheet.absoluteFill} /> : null}
        {favorite || e.custom ? (
          <View style={{ position: 'absolute', top: t.space.sm, left: t.space.sm, right: t.space.sm, flexDirection: 'row', justifyContent: 'space-between' }}>
            {e.custom ? <Badge text="Yours" /> : <View />}
            {favorite ? (
              // An agent's change to the favourite (through MCP) lights the star, as on the list's rows.
              <AgentField root="exercise_preferences" id={e.id} field={{ tbl: 'exercise_preferences', col: 'favorite' }} what="exercise">
                <View style={{ padding: t.space.xs, borderRadius: t.radius.pill, backgroundColor: t.colors.canvas }}>
                  <Glyph name="star.filled" size={t.type.kickerGlyph} color={t.colors.accent} />
                </View>
              </AgentField>
            ) : null}
          </View>
        ) : null}
      </View>
      <View style={{ padding: t.space.sm, gap: t.space.xs, flex: 1 }}>
        <Body style={{ fontWeight: '700' }} numberOfLines={2}>
          {e.name}
        </Body>
        <Label tone="muted" numberOfLines={1}>
          {exerciseLine(e, false)}
        </Label>
        {history ? (
          <Label tone="accent" numberOfLines={1}>
            {history}
          </Label>
        ) : null}
      </View>
    </Tile>
  );
}

/** A small label on a photo: a solid chip so it reads on any picture. */
function Badge({ text }: { text: string }) {
  const t = useTheme();
  return (
    <View style={{ paddingHorizontal: t.space.sm, paddingVertical: 2, borderRadius: t.radius.pill, backgroundColor: t.colors.canvas }}>
      <Label tone="accent">{text}</Label>
    </View>
  );
}

/**
 * A template on the shelf: how big it is, its name, the exercises in it, and when you last trained it.
 * `draft`: your unsaved edit. `starter`: a starter plan (templates/choices.ts), not a template of
 * yours, so it says so instead of "Not used yet".
 */
export function TemplateTile({ template, lastUsed, draft = false, starter = false, width, onPress }: { template: { name: string; exercises: readonly Pick<WorkoutExercise, 'name' | 'sets'>[] }; lastUsed: string | null; draft?: boolean; starter?: boolean; width: number; onPress: () => void }) {
  const t = useTheme();
  const name = template.name.trim() || 'New template';
  const when = draft ? 'Not saved yet · continue editing' : starter ? 'Starter plan · open it to make it yours' : lastUsed ? `Last trained ${workoutDate(lastUsed)}` : 'Not used yet';
  return (
    <Tile width={width} accent={draft} onPress={onPress} accessibilityLabel={`${name}, ${planSummary(template.exercises)}, ${when}`} style={{ padding: t.space.md, gap: t.space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
        <Glyph name="template" size={t.type.kickerGlyph} color={t.colors.accent} />
        <Label tone="accent" numberOfLines={1} style={{ flex: 1 }}>
          {planSummary(template.exercises)}
        </Label>
      </View>
      <Body weight="700" numberOfLines={2} style={{ fontSize: t.type.heading, lineHeight: 22 }}>
        {name}
      </Body>
      <Body tone="muted" numberOfLines={2} style={{ flex: 1 }}>
        {exerciseNames(template.exercises, 3) || 'Add exercises to it in the editor.'}
      </Body>
      <Label tone={draft ? 'accent' : 'muted'} numberOfLines={1}>
        {when}
      </Label>
    </Tile>
  );
}

const STATE_TEXT: Record<RoutineOverview['state'], string> = { 'not-started': 'Starts soon', running: 'On the go', finished: 'Finished' };

/** A routine on the shelf: where it stands, its name, what's next, and how far through it you are. */
export function RoutineTile({ name, overview, next, width, onPress }: { name: string; overview: RoutineOverview; next: string; width: number; onPress: () => void }) {
  const t = useTheme();
  const { done, missed, skipped, ahead } = overview.counts;
  const total = done + missed + skipped + ahead;
  const share = total ? done / total : 0;
  const live = overview.state === 'running';
  return (
    <Tile width={width} onPress={onPress} accessibilityLabel={`${name}, ${STATE_TEXT[overview.state]}, ${next}, ${done} of ${total} done`} style={{ padding: t.space.md, gap: t.space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
        <Glyph name="calendar" size={t.type.kickerGlyph} color={live ? t.colors.accent : t.colors.inkMuted} />
        <Label tone={live ? 'accent' : 'muted'} numberOfLines={1} style={{ flex: 1 }}>
          {STATE_TEXT[overview.state]}
        </Label>
      </View>
      <Body weight="700" numberOfLines={2} style={{ fontSize: t.type.heading, lineHeight: 22 }}>
        {name}
      </Body>
      <Body tone="muted" numberOfLines={2} style={{ flex: 1 }}>
        {next}
      </Body>
      <View style={{ gap: t.space.xs }}>
        <ProgressBar value={share} accessibilityLabel={`${done} of ${total} workouts done`} />
        <Label tone="muted">{`${done} of ${total} done`}</Label>
      </View>
    </Tile>
  );
}

/**
 * A finished workout on the Progress shelf (ADR 0045): when, its name, what was in it, how long it
 * ran and its headline number; its best record medal sits on the date line.
 */
export function WorkoutTile({ workout: w, width, onPress }: { workout: Workout; width: number; onPress: () => void }) {
  const t = useTheme();
  const { profile, units } = useProfile();
  const basis = useStatBasis();
  const head = headlineOf(workoutStats(w, { ...basis, bodyMassKg: w.bodyMassKg ?? profile.bodyMassKg }, units));
  const headText = head.id === 'sets' ? `${head.text} sets` : head.text;
  const medal = bestMedal(w.records);
  const prs = medal ? recordAchievements(w.records).length : 0;
  const name = w.name.trim() || 'Workout';
  return (
    <Tile
      width={width}
      onPress={onPress}
      accessibilityLabel={[name, workoutDate(w.startedAt), lengthOf(w), headText, medal ? `${prs} ${prs === 1 ? 'PR' : 'PRs'}, best ${MEDAL_NAMES[medal].toLowerCase()}` : null].filter(Boolean).join(', ')}
      style={{ padding: t.space.md, gap: t.space.sm }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
        <Glyph name="calendar" size={t.type.kickerGlyph} color={t.colors.accent} />
        <Label tone="accent" numberOfLines={1} style={{ flex: 1 }}>
          {workoutDate(w.startedAt)}
        </Label>
        {medal ? <Medal rank={medal} size={16} count={prs} /> : null}
      </View>
      <Body weight="700" numberOfLines={2} style={{ fontSize: t.type.heading, lineHeight: 22 }}>
        {name}
      </Body>
      <Body tone="muted" numberOfLines={2} style={{ flex: 1 }}>
        {exerciseNames(w.exercises, 3) || 'No exercises logged.'}
      </Body>
      <Label numberOfLines={1}>
        {`${lengthOf(w)} · ${headText}`}
      </Label>
    </Tile>
  );
}
