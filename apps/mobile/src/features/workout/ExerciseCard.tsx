import { memo, useCallback, useMemo, useState } from 'react';
import Animated, { FadeIn, FadeOut, LayoutAnimationConfig, useSharedValue } from 'react-native-reanimated';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { progressionStepName, setLabels, type ResolvedUnits, type WorkoutExercise } from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { IconAction } from '../../ui/IconAction';
import { CELL_H } from '../../ui/cellSize';
import { IconButton } from '../../ui/IconButton';
import { Dimmed } from '../../ui/focus/FocusDim';
import { useDialog } from '../../ui/dialog/DialogHost';
import { NoteBox, NoteField } from '../../ui/NoteField';
import { useAnchoredPicker } from '../../ui/picker/useAnchoredPicker';
import { SupersetSheet } from './SupersetSheets';
import { Body, Label } from '../../ui/Text';
import { Skeleton } from '../../ui/Skeleton';
import { LiveMark } from '../../ui/AgentEdit';
import { AgentField } from '../live/AgentField';
import { planFields } from '../live/fields';
import { AddRow, CardIcons, PlanCard, PlanCardSkeleton, RestAction, useRemoveExercise, type PlanCardProps } from './PlanCard';
import { usePlanEditor } from './PlanContext';
import { DEFAULT_REST_SEC } from './format';
import { useExercisePref } from '../exercises/catalog';
import { styleOf, typeName } from '../exercises/progression';
import { CHECK_W, ColumnHeader, INDEX_W, ROW_GAP, ROW_H, ROW_RIM, SET_GAP, SetRow, hasEndColumn } from './SetRow';
import { AddMedia, ExerciseMedia } from '../media/AddMedia';
import { TimeSetAction } from './TimeSetAction';

/** Opens an exercise's progression rule. */
export const openRule = (exerciseId: string) => router.push({ pathname: '/exercise/progression', params: { id: exerciseId } });

/**
 * What an exercise's progression rule did (ADR 0069), in one line; a tap opens the rule. In a workout: why
 * the sets start where they do. In a template: the type of progression that sets them, not the numbers here.
 */
export function RuleLine({ exercise: e }: { exercise: WorkoutExercise }) {
  const t = useTheme();
  const ed = usePlanEditor();
  const pref = useExercisePref(e.exerciseId);
  const line = ed.plan === 'workout' ? e.progression && progressionStepName(e.progression, e.metrics) : pref?.progression && typeName(styleOf(pref.progression), pref.progression.climb);
  if (!line) return null;
  return (
    <Dimmed>
      <Pressable
        onPress={() => openRule(e.exerciseId)}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={`Progression: ${line}`}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: ROW_GAP, opacity: pressed ? 0.6 : 1 })}
      >
        <View style={{ width: INDEX_W, alignItems: 'center' }}>
          <Glyph name="trend" size={16} color={t.colors.accent} />
        </View>
        <Label tone="ink" style={{ flex: 1 }}>{line}</Label>
      </Pressable>
    </Dimmed>
  );
}

/** Its stand-in while the screen opens: for the one that will open, actions, column labels and a row a set. */
export function ExerciseCardSkeleton({ exercise: e, open }: { exercise: WorkoutExercise; open: boolean }) {
  const t = useTheme();
  return (
    <PlanCardSkeleton names={1}>
      {open ? (
        <>
          <View style={{ flexDirection: 'row', gap: t.space.sm, paddingLeft: INDEX_W + ROW_GAP }}>
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} width={CELL_H} height={CELL_H} />
            ))}
          </View>
          <View>
            <View style={{ height: 19 }} />
            {e.sets.map((s, i) => (
              <Skeleton key={s.id} width="100%" height={ROW_H} style={{ borderRadius: ROW_H / 2, marginTop: i === 0 ? 0 : SET_GAP }} />
            ))}
          </View>
        </>
      ) : null}
    </PlanCardSkeleton>
  );
}

/**
 * One exercise of a plan: the active workout, a template being edited, or a read-only workout or
 * template (PlanContext). The whole header toggles it; the badge shows done/total (live) or the
 * set count, and is the chevron. Columns come from the exercise's metrics, never hard-coded.
 */
export const ExerciseCard = memo(function ExerciseCard({
  exercise: e,
  index,
  open,
  onToggle,
  onSetDone,
  revealKey,
  units,
}: PlanCardProps & { exercise: WorkoutExercise; units: ResolvedUnits }) {
  const t = useTheme();
  const ed = usePlanEditor();
  const a = ed.actions;
  const dialog = useDialog();
  const remove = useRemoveExercise();
  const pref = useExercisePref(e.exerciseId);
  // Where a rest dial opens for a set with no rest: the exercise's saved rest, else the app's.
  const restDefault = pref?.restSec ?? DEFAULT_REST_SEC;
  // One rest shared by every set shows on the Rest chip; mixed or none shows plain "Rest".
  const allRest = e.sets.length > 0 && e.sets.every((s) => s.restSec != null && s.restSec === e.sets[0]!.restSec) ? e.sets[0]!.restSec : null;
  const [noteOpen, setNoteOpen] = useState(e.note.length > 0);
  const bodyH = useSharedValue(0);
  const labels = useMemo(() => setLabels(e.sets), [e.sets]);
  const markOf = useCallback((setId: string) => labels[e.sets.findIndex((s) => s.id === setId)], [labels, e.sets]);
  const endColumn = hasEndColumn(ed);
  const setDone = useCallback(() => onSetDone?.(e.id, () => bodyH.value), [onSetDone, e.id, bodyH]);

  const more = useAnchoredPicker();
  const superset = () =>
    dialog.sheet((close) => <SupersetSheet exercises={ed.exercises!()} from={e.id} actions={a!} onAddNew={() => ed.addTo!(e.id)} close={close} />);

  return (
    <PlanCard
      ids={[e.id]}
      name={e.name}
      sets={e.sets}
      mark={planFields(ed.plan).exercise(e.id)}
      lead={<IconButton glyph="info" accessibilityLabel={`About ${e.name}`} onPress={() => router.push({ pathname: '/exercise/[id]', params: { id: e.exerciseId } })} />}
      title={
        <Body weight="700" style={{ flex: 1, fontSize: 18, paddingVertical: t.space.nest }} numberOfLines={2}>
          {e.name}
        </Body>
      }
      bodyH={bodyH}
      open={open}
      onToggle={onToggle}
      revealKey={revealKey}
    >
          {a ? (
            // What is done to the exercise itself, seldom, is in the menu at their end, in words.
            <CardIcons>
              <RestAction after="set" same={allRest} fallback={e.sets.find((s) => s.restSec)?.restSec ?? restDefault} onSet={(sec) => a.setRestAll(e.id, sec)} />
              <IconAction glyph="note" label={noteOpen ? 'Hide note' : 'Note'} active={noteOpen} onPress={() => setNoteOpen((v) => !v)} />
              <TimeSetAction exercise={e} bodyHeight={() => bodyH.value} />
              {ed.media ? <AddMedia engine={ed.media.engine} target={{ workoutId: ed.media.workoutId, exerciseInstanceId: e.id, setId: null }} as="icon" /> : null}
              <IconAction glyph="link" label="Superset" onPress={superset} />
              <IconAction glyph="trend" label="Progression" active={!!pref?.progression} onPress={() => openRule(e.exerciseId)} />
              <View ref={more.ref} collapsable={false}>
                <IconAction
                  glyph="more"
                  label="More"
                  onPress={() =>
                    more.open<'replace' | 'remove'>({
                      label: 'Exercise',
                      width: 220,
                      options: [
                        { value: 'replace', label: 'Replace exercise' },
                        { value: 'remove', label: 'Remove exercise' },
                      ],
                      tone: { remove: 'danger' },
                      onSelect: (v) => (v === 'replace' ? ed.replace!(e.id) : void remove(e)),
                    })
                  }
                />
              </View>
            </CardIcons>
          ) : ed.share ? (
            <CardIcons>
              <IconAction glyph="share" label="Share this exercise" onPress={() => ed.share!.exercise(e.id)} />
              {ed.media ? <AddMedia engine={ed.media.engine} target={{ workoutId: ed.media.workoutId, exerciseInstanceId: e.id, setId: null }} as="icon" /> : null}
            </CardIcons>
          ) : null}

          <RuleLine exercise={e} />

          {pref?.note ? (
            // The pinned note from the exercise's settings: the same in every workout and template.
            <AgentField root="exercise_preferences" id={e.exerciseId} field={{ tbl: 'exercise_preferences', col: 'note' }} what="exercise">
              <NoteBox mark="Pinned" text={pref.note} />
            </AgentField>
          ) : null}
          {a && noteOpen ? (
            <LiveMark field={planFields(ed.plan).exerciseNote(e.id)} active={open}>
              <Dimmed owner={`note:${e.id}`}>
                <NoteField value={e.note} onType={(n) => a.typeNote(e.id, n)} onCommit={(n) => a.setNote(e.id, n)} placeholder="Seat height 4, slow negatives…" spotlight={`note:${e.id}`} />
              </Dimmed>
            </LiveMark>
          ) : null}
          {!a && e.note ? (
            <LiveMark field={planFields(ed.plan).exerciseNote(e.id)} active={open}>
              <NoteBox text={e.note} />
            </LiveMark>
          ) : null}

          {ed.media ? (
            <Dimmed>
              <ExerciseMedia engine={ed.media.engine} workoutId={ed.media.workoutId} exerciseId={e.id} marks={markOf} bleed={t.space.sm} />
            </Dimmed>
          ) : null}

          <View>
            <Dimmed
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: ROW_GAP,
                paddingBottom: 2,
                // The columns line up with the cells inside the rows' glass.
                paddingHorizontal: ROW_RIM,
              }}
            >
              <Label style={{ width: INDEX_W, textAlign: 'center' }}>Set</Label>
              {e.metrics.map((m) => (
                <ColumnHeader key={m} metric={m} exercise={e} units={units} actions={a} />
              ))}
              {endColumn ? <View style={{ width: CHECK_W }} /> : null}
            </Dimmed>
            {/* Rows already there when the card mounts appear as-is; rows added or removed later fade. */}
            <LayoutAnimationConfig skipEntering>
              {e.sets.map((s, i) => (
                <Animated.View key={s.id} entering={FadeIn.duration(220)} exiting={FadeOut.duration(140)}>
                  <SetRow label={labels[i]!} set={s} exercise={e} units={units} order={(index * 1000 + i) * 10} hidden={!open} last={i === e.sets.length - 1} endColumn={endColumn} onDone={setDone} restDefault={restDefault} />
                </Animated.View>
              ))}
            </LayoutAnimationConfig>
          </View>

          {a ? (
            <AddRow label="Add set" onPress={() => a.addSet(e.id)} />
          ) : null}
    </PlanCard>
  );
});
