import { memo, useCallback, useMemo } from 'react';
import Animated, { FadeIn, FadeOut, LayoutAnimationConfig, useSharedValue } from 'react-native-reanimated';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { memberLetter, setLabels, type Block, type ResolvedUnits, type Turn } from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { LiveMark } from '../../ui/AgentEdit';
import { IconAction } from '../../ui/IconAction';
import { NoteBox } from '../../ui/NoteField';
import { Skeleton } from '../../ui/Skeleton';
import { Body, Label } from '../../ui/Text';
import { CELL_H } from '../../ui/cellSize';
import { useDialog } from '../../ui/dialog/DialogHost';
import { Dimmed } from '../../ui/focus/FocusDim';
import { useExercisePrefs } from '../exercises/catalog';
import { planFields } from '../live/fields';
import { AddMedia, ExerciseMedia } from '../media/AddMedia';
import { RuleLine, openRule } from './ExerciseCard';
import { AddRow, CardIcons, PlanCard, PlanCardSkeleton, RestAction, useRemoveExercise, type PlanCardProps } from './PlanCard';
import { ExerciseName } from './ExerciseName';
import { MemberBadge, useMemberColor } from './MemberBadge';
import { usePlanEditor } from './PlanContext';
import { INDEX_W, ROW_GAP, ROW_H, SET_GAP, SetRow, hasEndColumn } from './SetRow';
import { TimeSetAction } from './TimeSetAction';
import { MemberSheet, OrderSheet, SupersetSheet } from './SupersetSheets';
import { DEFAULT_REST_SEC, columnLabel, setsLine, unitFor } from './format';

/** Sets done one after the other by the same exercise. */
interface Run {
  member: number;
  turns: Turn[];
}
function runsOf(b: Block): Run[] {
  const out: Run[] = [];
  for (const x of b.turns) {
    const last = out.at(-1);
    if (last?.member === x.member) last.turns.push(x);
    else out.push({ member: x.member, turns: [x] });
  }
  return out;
}

/** Only this superset's own exercises redraw it, not a tick elsewhere in the workout. */
const sameCard = (a: SupersetCardProps, b: SupersetCardProps) =>
  a.index === b.index &&
  a.open === b.open &&
  a.onToggle === b.onToggle &&
  a.onSetDone === b.onSetDone &&
  a.revealKey === b.revealKey &&
  a.units === b.units &&
  a.block.exercises.length === b.block.exercises.length &&
  a.block.exercises.every((e, i) => e === b.block.exercises[i]);

type SupersetCardProps = PlanCardProps & { block: Block; units: ResolvedUnits };

/**
 * A superset (ADR 0070): one card for exercises done together, its sets in the order they are done, so you go
 * straight down it. Each exercise has a letter on its own colour; where the next set is another exercise's, a
 * slim line names it, and its sets carry a rail of its colour.
 */
export const SupersetCard = memo(function SupersetCard({ block: b, index, open, onToggle, onSetDone, revealKey, units }: SupersetCardProps) {
  const t = useTheme();
  const ed = usePlanEditor();
  const a = ed.actions;
  const dialog = useDialog();
  const prefs = useExercisePrefs();
  const color = useMemberColor();
  const remove = useRemoveExercise();
  const bodyH = useSharedValue(0);
  const first = b.exercises[0]!;
  const ids = b.exercises.map((e) => e.id);
  const runs = runsOf(b);
  const labels = useMemo(() => b.exercises.map((e) => setLabels(e.sets)), [b.exercises]);
  // One rest after every round shows on its chip; rounds that differ, or none, show plain "Rest".
  const rests = [...new Set(b.turns.flatMap((x) => x.set.restSec ?? []))];
  const rest = rests.length === 1 ? rests[0]! : null;
  const setDone = useCallback(() => onSetDone?.(first.id, () => bodyH.value), [onSetDone, first.id, bodyH]);
  const spoken = `Superset: ${b.exercises.map((e, i) => `${memberLetter(i)} ${e.name}`).join(', ')}`;

  const about = (exerciseId: string) => router.push({ pathname: '/exercise/[id]', params: { id: exerciseId } });
  const openMember = (member: number) => {
    const e = b.exercises[member]!;
    if (!a) return about(e.exerciseId);
    dialog.sheet((close) => (
      <MemberSheet
        block={b}
        member={member}
        units={units}
        actions={a}
        close={close}
        onAbout={() => about(e.exerciseId)}
        onReplace={() => ed.replace!(e.id)}
        onRule={() => openRule(e.exerciseId)}
        onRemove={() => void remove(e)}
      />
    ));
  };
  const edit = () => dialog.sheet((close) => <SupersetSheet exercises={ed.exercises!()} from={first.id} actions={a!} onAddNew={() => ed.addTo!(first.id)} close={close} />);
  const order = () => dialog.sheet((close) => <OrderSheet block={b} units={units} actions={a!} close={close} />);
  const split = async () => {
    const yes = await dialog.confirm({ title: 'Split up the superset?', message: 'Each exercise gets its own card again and keeps its sets, with the rest after every one.', confirmLabel: 'Split up' });
    if (yes) a?.splitSuperset(first.id);
  };

  return (
    <PlanCard
      ids={ids}
      name={spoken}
      asks={b.exercises.map((e, i) => `${memberLetter(i)} ${setsLine(e, units)}`).join(', ')}
      sets={b.turns.map((x) => x.set)}
      mark={b.exercises.flatMap((e) => planFields(ed.plan).exercise(e.id))}
      lead={<Glyph name="link" size={20} color={t.colors.inkMuted} />}
      title={
        <View style={{ flex: 1, gap: t.space.xs, paddingVertical: t.space.nest }}>
          {b.exercises.map((e, i) => (
            <View key={e.id} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
              <MemberBadge member={i} />
              <ExerciseName exercise={e} units={units} />
            </View>
          ))}
        </View>
      }
      bodyH={bodyH}
      open={open}
      onToggle={onToggle}
      revealKey={revealKey}
    >
          {a ? (
            <CardIcons>
              <RestAction after="round" same={rest} fallback={rests[0] ?? DEFAULT_REST_SEC} onSet={(sec) => a.setRoundRest(first.id, sec)} />
              <IconAction glyph="order" label="Order of the sets" onPress={order} />
              <IconAction glyph="dumbbell" label="Exercises in it" onPress={edit} />
              <IconAction glyph="unlink" label="Split up" onPress={() => void split()} />
            </CardIcons>
          ) : null}

          {/* Rows already there when the card mounts appear as-is; rows added or removed later fade. */}
          <LayoutAnimationConfig skipEntering>
            {runs.map((run, r) => {
              const e = b.exercises[run.member]!;
              const pref = prefs.get(e.exerciseId);
              const opening = runs.findIndex((x) => x.member === run.member) === r;
              return (
                <Animated.View key={run.turns[0]!.set.id} entering={FadeIn.duration(220)} exiting={FadeOut.duration(140)} style={{ gap: t.space.xs }}>
                  <View pointerEvents="none" style={{ position: 'absolute', left: -t.space.xs - 1, top: 0, bottom: 0, width: t.effects.rail / 2, borderRadius: t.radius.pill, backgroundColor: color(run.member) }} />
                  <Dimmed>
                    <Pressable
                      onPress={() => openMember(run.member)}
                      hitSlop={{ top: 4, bottom: 4 }}
                      accessibilityRole="button"
                      accessibilityLabel={`${memberLetter(run.member)}, ${e.name}. ${a ? 'Options' : 'About'}`}
                      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: ROW_GAP, minHeight: 28, borderRadius: t.radius.sm, backgroundColor: pressed ? t.colors.raised : 'transparent' })}
                    >
                      <View style={{ width: INDEX_W, alignItems: 'center' }}>
                        <MemberBadge member={run.member} />
                      </View>
                      <Body weight="700" style={{ flex: 1, fontSize: 15 }} numberOfLines={1}>
                        {e.name}
                      </Body>
                      <TimeSetAction exercise={e} setIds={run.turns.map((x) => x.set.id)} bodyHeight={() => bodyH.value} size={28} />
                      {ed.media && opening ? <AddMedia engine={ed.media.engine} target={{ workoutId: ed.media.workoutId, exerciseInstanceId: e.id, setId: null }} as="icon" size={28} /> : null}
                      <Label numberOfLines={1}>{e.metrics.map((m) => columnLabel(m, unitFor(m, e, units))).join(' · ')}</Label>
                      {ed.share && opening ? (
                        <IconAction glyph="share" size={28} label={`Share ${e.name}`} onPress={() => ed.share!.exercise(e.id)} />
                      ) : (
                        <View style={{ transform: [{ rotate: '-90deg' }] }}>
                          <Glyph name="chevron.down" size={10} color={t.colors.inkMuted} />
                        </View>
                      )}
                    </Pressable>
                  </Dimmed>
                  {opening ? <RuleLine exercise={e} /> : null}
                  {opening && pref?.note ? <Dimmed><NoteBox mark="Pinned" text={pref.note} /></Dimmed> : null}
                  {opening && e.note ? (
                    <LiveMark field={planFields(ed.plan).exerciseNote(e.id)} active={open}>
                      <Dimmed><NoteBox text={e.note} /></Dimmed>
                    </LiveMark>
                  ) : null}
                  {ed.media && opening ? (
                    <Dimmed>
                      <ExerciseMedia engine={ed.media.engine} workoutId={ed.media.workoutId} exerciseId={e.id} marks={(setId) => labels[run.member]![e.sets.findIndex((s) => s.id === setId)]} bleed={t.space.sm} />
                    </Dimmed>
                  ) : null}
                  <View>
                    {run.turns.map((x, i) => (
                      <SetRow
                        key={x.set.id}
                        label={labels[run.member]![x.index]!}
                        set={x.set}
                        exercise={e}
                        units={units}
                        order={(index * 1000 + b.turns.indexOf(x)) * 10}
                        hidden={!open}
                        last={i === run.turns.length - 1}
                        endColumn={hasEndColumn(ed)}
                        onDone={setDone}
                        restDefault={pref?.restSec ?? DEFAULT_REST_SEC}
                      />
                    ))}
                  </View>
                </Animated.View>
              );
            })}
          </LayoutAnimationConfig>

          {a ? <AddRow label="Add round" onPress={() => a.addRound(first.id)} /> : null}
    </PlanCard>
  );
}, sameCard);

/** Stand-in while the screen opens, as ExerciseCardSkeleton: the same header lines and one row per set. */
export function SupersetCardSkeleton({ block: b, open }: { block: Block; open: boolean }) {
  const t = useTheme();
  return (
    <PlanCardSkeleton names={b.exercises.length}>
      {open ? (
        <>
          <View style={{ height: CELL_H }} />
          {runsOf(b).map((run) => (
            <View key={run.turns[0]!.set.id} style={{ gap: t.space.xs }}>
              <View style={{ height: 28 }} />
              <View style={{ gap: SET_GAP }}>
                {run.turns.map((x) => (
                  <Skeleton key={x.set.id} width="100%" height={ROW_H} style={{ borderRadius: ROW_H / 2 }} />
                ))}
              </View>
            </View>
          ))}
        </>
      ) : null}
    </PlanCardSkeleton>
  );
}
