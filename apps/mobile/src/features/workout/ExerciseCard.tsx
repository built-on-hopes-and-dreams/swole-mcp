import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import Animated, { Easing, ReduceMotion, FadeIn, FadeOut, LayoutAnimationConfig, useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { Pressable, View, type ViewStyle } from 'react-native';
import { router } from 'expo-router';
import { UNITS, inSentence, setLabels, setName, setType, withAlpha, type MetricId, type ResolvedUnits, type SetTypeId, type UnitId, type WorkoutExercise, type WorkoutSet } from '@swole/shared';
import { Glyph, useTheme, type Theme } from '../../theme/ThemeProvider';
import { Checkbox } from '../../ui/Checkbox';
import { IconAction } from '../../ui/IconAction';
import { CELL_H, FIXED_TEXT_MAX, TWO_LINE_TEXT_MAX } from '../../ui/cellSize';
import { Collapsible } from '../../ui/Collapsible';
import { IconButton } from '../../ui/IconButton';
import { Dimmed } from '../../ui/focus/FocusDim';
import { CountBadge } from '../../ui/CountBadge';
import { useDialog } from '../../ui/dialog/DialogHost';
import { NoteField } from '../../ui/NoteField';
import { NumberCell, cellText } from '../../ui/NumberCell';
import { SwipeToDelete } from '../../ui/SwipeToDelete';
import { ReorderHandle } from '../../ui/reorder/Reorder';
import { useRevealAbovePad } from '../../ui/keypad/KeypadScrollView';
import { useAnchoredPicker } from '../../ui/picker/useAnchoredPicker';
import { Body, Label } from '../../ui/Text';
import { Skeleton } from '../../ui/Skeleton';
import { LiveMark } from '../../ui/AgentEdit';
import { AgentField } from '../live/AgentField';
import { planFields } from '../live/fields';
import { usePlanEditor } from './PlanContext';
import { DEFAULT_REST_SEC, REST_MAX_SEC, columnLabel, columnTitle, formatRest, formatRestClock, unitChoices, unitFor } from './format';
import { useExercisePref } from '../exercises/catalog';
import { useDurationPopover } from '../../ui/duration/DurationPopover';
import { HoldMenuTrigger, holdMenuActions } from '../../ui/holdmenu/HoldMenu';
import { setTypeMark } from '../../ui/SetMark';
import { useNow } from '../../lib/useNow';
import { perfLap, perfStart } from '../../lib/perf';
import { useRestAfter, workoutTimer } from './timer';
import type { PlanActions } from './planEdits';
import { SetOptionsSheet } from './SetOptionsSheet';
import { haptic } from '../../lib/haptics';
import { useStore } from 'zustand';
import { Medal, MEDAL_NAMES } from '../../ui/Medal';
import { NO_LIVE_RECORDS } from '../performance/live';
import { SetPerformanceSheet } from '../performance/SetPerformance';

/** Set number and checkbox are squares the height of a cell; one gap between everything in a row. */
export const INDEX_W = CELL_H;
const CHECK_W = CELL_H;
export const ROW_GAP = 8;

/**
 * Each exercise is its own panel (ADR 0045): a rounded surface a little in from the screen edge, so
 * cards read as cards and the gap between them separates exercises. The outline says where the card
 * stands: quiet when closed, brighter when open, green once every set is done. Corners follow the
 * set rows inside (row radius plus the padding around them).
 */
export function cardPanel(t: Theme, state: 'closed' | 'open' | 'complete'): ViewStyle {
  return {
    marginHorizontal: t.space.xs,
    backgroundColor: t.colors.surface,
    borderRadius: t.radius.sm + t.space.sm,
    borderWidth: t.effects.stroke,
    borderColor: state === 'complete' ? withAlpha(t.colors.done, t.effects.typeBox.border) : state === 'open' ? t.colors.edge : t.colors.line,
  };
}
/** How far a card's content sits from the screen edge: its margin, outline and padding. Lines the header up with the cards (ADR 0033). */
export const cardContentInset = (t: Theme) => t.space.xs + t.effects.stroke + t.space.sm;

/**
 * Stand-in for a card while the screen opens (ADR 0003): the same header row as the real card
 * (info button, title, done/total badge) and, for the card that will open, the same body (actions,
 * column labels, one row per set with its rest under the number, Add set), with the real paddings,
 * so the content lands where the skeleton was.
 */
export function ExerciseCardSkeleton({ exercise: e, open }: { exercise: WorkoutExercise; open: boolean }) {
  const t = useTheme();
  return (
    <View style={cardPanel(t, open ? 'open' : 'closed')}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: ROW_GAP, paddingVertical: t.space.sm, paddingHorizontal: t.space.sm }}>
        <View style={{ width: INDEX_W, alignItems: 'center' }}>
          <Skeleton width={INDEX_W} height={INDEX_W} style={{ borderRadius: INDEX_W / 2 }} />
        </View>
        <View style={{ flex: 1 }}>
          <Skeleton width="70%" height={22} />
        </View>
        <Skeleton width={56} height={CELL_H} />
      </View>
      {open ? (
        <View style={{ paddingHorizontal: t.space.sm, paddingBottom: t.space.sm, gap: t.space.sm }}>
          <View style={{ flexDirection: 'row', gap: t.space.sm, paddingLeft: INDEX_W + ROW_GAP }}>
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} width={CELL_H} height={CELL_H} />
            ))}
          </View>
          <View>
            <View style={{ height: 19 }} />
            {e.sets.map((s, i) => (
              <View key={s.id} style={{ flexDirection: 'row', alignItems: 'center', gap: ROW_GAP, marginTop: i === 0 ? 0 : t.space.sm }}>
                <Skeleton width={INDEX_W} height={CELL_H} />
                {e.metrics.map((m) => (
                  <View key={m} style={{ flex: 1 }}>
                    <Skeleton width="100%" height={CELL_H} />
                  </View>
                ))}
                <Skeleton width={CHECK_W} height={CELL_H} />
              </View>
            ))}
          </View>
          <Skeleton width="100%" height={CELL_H} />
        </View>
      ) : null}
    </View>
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
  revealKey = 0,
  units,
}: {
  exercise: WorkoutExercise;
  /** Position in the plan: orders the keypad's next/previous across cards. */
  index: number;
  open: boolean;
  /** `collapsingBy` = body height about to disappear (0 when opening), so the list can hold its scroll. */
  onToggle: (id: string, collapsingBy: number) => void;
  /** Live: a set was just ticked; `bodyHeight` reads the open body's height (for the scroll hold). */
  onSetDone?: (id: string, bodyHeight: () => number) => void;
  /** Changes when this card was opened by auto-advance: scroll it into view once it has opened. */
  revealKey?: number;
  units: ResolvedUnits;
}) {
  const t = useTheme();
  const ed = usePlanEditor();
  const a = ed.actions;
  const live = ed.mode === 'live';
  const dialog = useDialog();
  const restAll = useDurationPopover();
  const pref = useExercisePref(e.exerciseId);
  // Where a rest dial opens for a set with no rest: the exercise's saved rest, else the app's.
  const restDefault = pref?.restSec ?? DEFAULT_REST_SEC;
  // One rest shared by every set shows on the Rest chip; mixed or none shows plain "Rest".
  const allRest = e.sets.length > 0 && e.sets.every((s) => s.restSec != null && s.restSec === e.sets[0]!.restSec) ? e.sets[0]!.restSec : null;
  const [noteOpen, setNoteOpen] = useState(e.note.length > 0);
  const done = e.sets.filter((s) => s.doneAt).length;
  const bodyH = useSharedValue(0);
  const labels = useMemo(() => setLabels(e.sets), [e.sets]);
  const endColumn = hasEndColumn(ed);
  const card = useRef<ComponentRef<typeof View>>(null);
  const reveal = useRevealAbovePad();
  const settleMs = t.motion.base + 130;
  useEffect(() => {
    if (!revealKey) return;
    // After the open (and the collapse above it) settles, so the measured position is final.
    const id = setTimeout(() => reveal?.showBlock(card.current), settleMs);
    return () => clearTimeout(id);
  }, [revealKey, reveal, settleMs]);
  const setDone = useCallback(() => onSetDone?.(e.id, () => bodyH.value), [onSetDone, e.id, bodyH]);

  const remove = async () => {
    const yes = await dialog.confirm({
      title: 'Remove exercise?',
      message: `${e.name} and its ${e.sets.length} sets leave this ${live ? 'workout' : 'template'}.`,
      confirmLabel: 'Remove',
      tone: 'danger',
    });
    if (yes) a?.removeExercise(e.id);
  };

  const header = (
    <Pressable
      onPress={() => {
        haptic('card');
        onToggle(e.id, open ? bodyH.value : 0);
      }}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={live ? `${e.name}, ${done} of ${e.sets.length} sets done` : `${e.name}, ${e.sets.length} sets`}
      accessibilityHint={a ? 'Hold 1 second, then drag, to reorder' : undefined}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: ROW_GAP,
        paddingVertical: t.space.sm,
        // Full-width press highlight. Info sits in the set-number column, the title over the first input.
        paddingHorizontal: t.space.sm,
        // The press highlight keeps the card's top corners (and all four while it is closed).
        borderTopLeftRadius: t.radius.sm + t.space.sm,
        borderTopRightRadius: t.radius.sm + t.space.sm,
        borderBottomLeftRadius: open ? 0 : t.radius.sm + t.space.sm,
        borderBottomRightRadius: open ? 0 : t.radius.sm + t.space.sm,
        backgroundColor: pressed ? t.colors.raised : 'transparent',
      })}
    >
      <View style={{ width: INDEX_W, alignItems: 'center' }}>
        <IconButton
          glyph="info"
          accessibilityLabel={`About ${e.name}`}
          onPress={() => router.push({ pathname: '/exercise/[id]', params: { id: e.exerciseId } })}
        />
      </View>
      <Body weight="700" style={{ flex: 1, fontSize: 18 }} numberOfLines={2}>
        {e.name}
      </Body>
      {live ? <CountBadge done={done} total={e.sets.length} open={open} /> : <CountBadge label={`${e.sets.length} ${e.sets.length === 1 ? 'set' : 'sets'}`} open={open} />}
    </Pressable>
  );

  return (
    <View ref={card} collapsable={false} style={cardPanel(t, live && e.sets.length > 0 && done >= e.sets.length ? 'complete' : open ? 'open' : 'closed')}>
      {/* An agent's change anywhere in this exercise lights its title, so a closed card shows it too. */}
      <LiveMark field={planFields(ed.plan).exercise(e.id)}>
        <Dimmed>{a ? <ReorderHandle id={e.id}>{header}</ReorderHandle> : header}</Dimmed>
      </LiveMark>

      <Collapsible open={open} resize="spring" height={bodyH}>
        <View style={{ paddingHorizontal: t.space.sm, paddingBottom: t.space.sm, gap: t.space.sm }}>
          {a ? (
            // Icon-only actions, left to right from the title's left edge; hold one to see its name.
            <Dimmed style={{ flexDirection: 'row', gap: t.space.sm, paddingLeft: INDEX_W + ROW_GAP, zIndex: 1 }}>
              <View ref={restAll.ref} collapsable={false}>
                <IconAction
                  glyph="timer"
                  label={allRest ? `Rest ${formatRest(allRest)} after every set` : 'Rest after every set'}
                  badge={allRest ? formatRest(allRest) : undefined}
                  active={allRest != null}
                  onPress={() =>
                    restAll.open({
                      value: allRest ?? undefined,
                      fallback: e.sets.find((s) => s.restSec)?.restSec ?? restDefault,
                      maxSec: REST_MAX_SEC,
                      secondStep: 5,
                      onCommit: (sec) => a.setRestAll(e.id, sec),
                      onClear: () => a.setRestAll(e.id, null),
                      clearLabel: 'No rest',
                    })
                  }
                />
              </View>
              <IconAction glyph="note" label={noteOpen ? 'Hide note' : 'Note'} active={noteOpen} onPress={() => setNoteOpen((v) => !v)} />
              {ed.replace ? <IconAction glyph="swap" label="Replace exercise" onPress={() => ed.replace!(e.id)} /> : null}
              <IconAction glyph="trash" label="Remove exercise" tone="danger" onPress={remove} />
            </Dimmed>
          ) : ed.share ? (
            <View style={{ flexDirection: 'row', gap: t.space.sm, paddingLeft: INDEX_W + ROW_GAP, zIndex: 1 }}>
              <IconAction glyph="share" label="Share this exercise" onPress={() => ed.share!.exercise(e.id)} />
            </View>
          ) : null}

          {pref?.note ? (
            // The pinned note from the exercise's settings: the same in every workout and template.
            <AgentField root="exercise_preferences" id={e.exerciseId} field={{ tbl: 'exercise_preferences', col: 'note' }} what="exercise">
              <View style={{ flexDirection: 'row', gap: ROW_GAP }} accessibilityLabel={`Pinned note: ${pref.note}`}>
                <Label style={{ width: INDEX_W, textAlign: 'center' }}>Pin</Label>
                <Body tone="muted" style={{ flex: 1 }}>
                  {pref.note}
                </Body>
              </View>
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
              <Body tone="muted" style={{ paddingLeft: INDEX_W + ROW_GAP, fontStyle: 'italic' }}>
                {e.note}
              </Body>
            </LiveMark>
          ) : null}

          <View>
            <Dimmed
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: ROW_GAP,
                paddingBottom: 2,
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
            <Dimmed>
              {/* A quiet outline button across the card: the sets are what the card is about, not adding one. */}
              <Pressable
                onPress={() => a.addSet(e.id)}
                accessibilityRole="button"
                style={({ pressed }) => ({
                  height: CELL_H,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: t.space.xs,
                  borderRadius: t.radius.sm,
                  borderWidth: t.effects.stroke,
                  borderColor: t.colors.edge,
                  backgroundColor: pressed ? t.colors.raised : 'transparent',
                })}
              >
                <Glyph name="plus" size={12} color={t.colors.inkMuted} />
                <Label tone="muted" numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX}>Add set</Label>
              </Pressable>
            </Dimmed>
          ) : null}
        </View>
      </Collapsible>
    </View>
  );
});

/** The column after the values: the tick, in a live workout only. */
const hasEndColumn = (ed: ReturnType<typeof usePlanEditor>) => ed.mode === 'live';

/** Column title; tapping it switches the unit for this exercise (kg ↔ lb), when it can be edited and there's a choice. */
function ColumnHeader({ metric: m, exercise: e, units, actions: a }: { metric: MetricId; exercise: WorkoutExercise; units: ResolvedUnits; actions: PlanActions | null }) {
  const t = useTheme();
  const picker = useAnchoredPicker();
  const unit = unitFor(m, e, units);
  const choices = unitChoices(m);
  const label = columnLabel(m, unit);
  if (!a || choices.length < 2) return <Label style={{ flex: 1, textAlign: 'center' }} numberOfLines={1}>{label}</Label>;
  return (
    <Pressable
      ref={picker.ref}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={`${columnTitle(m, unit)} column unit`}
      onPress={() =>
        picker.open<UnitId>({
          label: 'Unit',
          width: 180,
          options: choices.map((u) => ({
            value: u,
            label: UNITS[u].label,
            detail: UNITS[u].symbol,
          })),
          selected: unit,
          onSelect: (u) => a.setDisplayUnit(e.id, m, u),
        })
      }
      style={{
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 2,
      }}
    >
      <Label tone="ink" numberOfLines={1}>{label}</Label>
      <Glyph name="chevron.down" size={10} color={t.colors.inkMuted} />
    </Pressable>
  );
}

/**
 * Rows re-render only when their own set (or what they show of the exercise) changes: ticking a set
 * or typing a value redraws that row, not every row of the card.
 */
const sameRow = (a: SetRowProps, b: SetRowProps) =>
  a.set === b.set &&
  a.label === b.label &&
  a.units === b.units &&
  a.order === b.order &&
  a.hidden === b.hidden &&
  a.last === b.last &&
  a.endColumn === b.endColumn &&
  a.onDone === b.onDone &&
  a.restDefault === b.restDefault &&
  a.exercise.id === b.exercise.id &&
  a.exercise.name === b.exercise.name &&
  a.exercise.metrics === b.exercise.metrics &&
  a.exercise.display === b.exercise.display &&
  a.exercise.setTypes === b.exercise.setTypes;

interface SetRowProps {
  label: string;
  set: WorkoutSet;
  exercise: WorkoutExercise;
  units: ResolvedUnits;
  /** Keypad order of this row's first field; the others follow in column order. */
  order: number;
  /** The card is collapsed: its fields are out of reach of next/previous. */
  hidden: boolean;
  /** Last set of the exercise: no gap after it. */
  last: boolean;
  /** The column after the values (the tick) is shown on this card. */
  endColumn: boolean;
  /** Live: called right after this set is ticked (auto-advance decides what follows). */
  onDone: () => void;
  /** Where the rest dial opens when the set has no rest (the exercise's saved rest, else the app's). */
  restDefault: number;
}

const SetRow = memo(function SetRow({ label, set: s, exercise: e, units, order, hidden, last, endColumn, onDone, restDefault }: SetRowProps) {
  const t = useTheme();
  const ed = usePlanEditor();
  const a = ed.actions;
  const dialog = useDialog();
  const live = ed.mode === 'live' ? ed.live : undefined;
  const locked = s.doneAt !== null && ed.mode === 'live';
  // The type's colour marks the set box, done or not (ADR 0039).
  const typeColor = t.colors.setType[s.type];
  const typeItems = useMemo(
    () => e.setTypes.map((id) => ({ value: id, label: setType(id).label, mark: setTypeMark(id), color: t.colors.setType[id] })),
    [e.setTypes, t.colors.setType],
  );
  const pickType = (type: SetTypeId) => a?.setSetType(e.id, s.id, type);
  // Live: this row re-renders when its own medal changes; view: the finished workout's medal.
  const liveMedal = useStore(live?.records ?? NO_LIVE_RECORDS, (r) => r.bySet[s.id]);
  const medal = live ? liveMedal : ed.mode === 'view' ? ed.medal?.(s.id) : undefined;
  const viewRanks = ed.mode === 'view' && s.doneAt ? ed.ranks?.(s.id) : undefined;
  useEffect(() => {
    if (locked) perfLap(`tick:${s.id}`, 'tick: row shows done', true);
  }, [locked, s.id]);

  const toggle = async () => {
    if (!live) return;
    if (!locked) {
      perfStart(`tick:${s.id}`);
      haptic('tick');
      live.complete(e.id, s.id);
      perfLap(`tick:${s.id}`, 'tick: store updated');
      // The set's rest starts the moment it is ticked; it replaces whatever timer was running.
      if (s.restSec) workoutTimer.countdown(live.workoutId, s.restSec, { exerciseId: e.id, setId: s.id });
      onDone();
      return;
    }
    const yes = await dialog.confirm({
      title: 'Reset set?',
      message: `${setName(s.type, label)} goes back to not done and its values unlock.`,
      confirmLabel: 'Reset',
    });
    if (yes) {
      live.reset(e.id, s.id);
      workoutTimer.cancelRestFor(s.id);
    }
  };

  // The set's own performance shows once it is done: in the options (editable) or alone (read-only).
  const openOptions = () => {
    const ranks = s.doneAt ? (live ? live.records.getState().ranks?.sets.get(s.id) : viewRanks) : undefined;
    const performance = ranks ? { ranks, units } : undefined;
    if (a) dialog.sheet((close) => <SetOptionsSheet exercise={e} set={s} label={label} actions={a} performance={performance} close={close} restDefault={restDefault} />);
    else if (performance || share)
      dialog.sheet((close) => <SetPerformanceSheet exercise={e} type={s.type} label={label} ranks={ranks ?? []} units={units} close={close} onShare={share && (() => close(share))} />);
  };
  // Your own finished set can be shared from its detail, ranked or not (ADR 0029).
  const share = ed.mode === 'view' && s.doneAt && ed.share ? () => ed.share!.set(e.id, s.id) : undefined;
  const opens = !!a || !!viewRanks || !!share;

  const row = (
    <LiveMark field={planFields(ed.plan).set(s.id)} active={!hidden}>
      <Dimmed owner={s.id}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: ROW_GAP }}>
          {/* A done row is green, faint under the set number and deepest at the checkbox. The tint
              is its own clipped layer, rounded as the checkbox is, so every done row has the same
              corners whatever else the row draws (ADR 0042, 0045). */}
          {locked ? (
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                borderRadius: t.radius.sm,
                overflow: 'hidden',
                backgroundImage: `linear-gradient(90deg, ${withAlpha(t.colors.done, t.effects.doneTint.from)}, ${withAlpha(t.colors.done, t.effects.doneTint.to)})`,
              }}
            />
          ) : null}
          {/* Set box (ADR 0039, look restored in 0040): one plain button, as the set number always
              looked, holding the set's number or letter in its type's colour and, under it, the
              rest after the set. Tap for the set's options (type, rest, note); hold and slide for
              its type. */}
          <View style={{ width: INDEX_W, height: CELL_H }}>
            <HoldMenuTrigger items={typeItems} value={s.type} title={`${setName(s.type, label)}: type`} onSelect={pickType} enabled={!!a && typeItems.length > 1}>
              <Pressable
                onPress={openOptions}
                // In a finished workout, a hold goes straight to sharing a set of your own (ADR 0029).
                onLongPress={share}
                disabled={!opens}
                hitSlop={{ top: 4, bottom: 4, left: 8, right: 4 }}
                accessibilityRole={opens ? 'button' : 'text'}
                accessibilityLabel={`${setName(s.type, label)}${medal ? `, ${MEDAL_NAMES[medal]} medal` : ''}${s.restSec ? `, rest ${formatRest(s.restSec)}` : ''}${a ? '. Options' : opens ? '. Performance' : ''}`}
                {...(a && typeItems.length > 1 ? holdMenuActions(typeItems, pickType) : {})}
                style={({ pressed }) => ({
                  height: CELL_H,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: t.radius.sm,
                  backgroundColor: pressed ? t.colors.raised : 'transparent',
                })}
              >
                <Body weight="700" numberOfLines={1} maxFontSizeMultiplier={TWO_LINE_TEXT_MAX} style={{ color: typeColor, fontSize: 15, lineHeight: 18 }}>
                  {label}
                </Body>
                {s.restSec ? <RestLine workoutId={ed.mode === 'live' ? ed.live?.workoutId : undefined} set={s} /> : null}
                {medal ? (
                  <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', top: 0, right: 0 }}>
                    <Medal rank={medal} size={12} />
                  </View>
                ) : null}
              </Pressable>
            </HoldMenuTrigger>
          </View>
          {e.metrics.map((m, mi) => {
            const unit = unitFor(m, e, units);
            if (!a)
              return (
                <View key={m} style={{ flex: 1, height: CELL_H, alignItems: 'center', justifyContent: 'center' }}>
                  <Body weight="700" style={{ fontSize: 18, fontVariant: ['tabular-nums'] }} numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX}>
                    {s.values[m] == null ? '–' : cellText(s.values[m], unit)}
                  </Body>
                </View>
              );
            return (
              <NumberCell
                key={`${m}:${unit}`}
                si={s.values[m]}
                unit={unit}
                locked={locked}
                placeholder="–"
                label={`${setName(s.type, label)} · ${columnTitle(m, unit)}`}
                group={s.id}
                order={order + mi}
                hidden={hidden}
                onType={(v) => a.typeValue(e.id, s.id, m, v)}
                onCommit={(v) => a.setValue(e.id, s.id, m, v)}
              />
            );
          })}
          {live ? (
            <View style={{ width: CHECK_W }}>
              <Checkbox checked={locked} onPress={toggle} label={`${setName(s.type, label)} done`} size={CELL_H} tone="done" />
            </View>
          ) : null}
        </View>
        {s.note ? (
          <Pressable onPress={openOptions} disabled={!opens} style={{ paddingLeft: INDEX_W + ROW_GAP, paddingBottom: 4 }}>
            <Body tone="muted" style={{ fontSize: 14, fontStyle: 'italic' }} numberOfLines={2}>
              {s.note}
            </Body>
          </Pressable>
        ) : null}
      </Dimmed>
    </LiveMark>
  );

  return (
    <>
      {a ? (
        <SwipeToDelete
          confirm={() =>
            dialog.confirm({
              title: `Delete ${inSentence(setName(s.type, label))}?`,
              confirmLabel: 'Delete',
              tone: 'danger',
            })
          }
          onDelete={() => a.removeSet(e.id, s.id)}
        >
          {/* Dimmed inside the swipe row, which turns opaque once it moves, over the red underlay. */}
          {row}
        </SwipeToDelete>
      ) : (
        row
      )}
      {/* The same small gap after every set; rest lives in the set column, not between rows. */}
      {last ? null : <View style={{ height: t.space.sm }} />}
    </>
  );
}, sameRow);

/**
 * The rest after a set, under its number in the set box: the planned time, or while resting (live)
 * the time left in the accent with a bar that empties. Part of the set box; the rest is changed in
 * the set's options.
 */
function RestLine({ workoutId, set: s }: { workoutId: string | undefined; set: WorkoutSet }) {
  // Only the live workout has a running rest (a template shares its set ids with workouts from it).
  const live = useRestAfter(workoutId, s.id);
  const now = useNow(1000, live?.endsAt ?? null);
  const left = live ? Math.max(0, (live.endsAt - now) / 1000) : 0;
  const resting = live !== null && left > 0;
  return (
    <View pointerEvents="none" style={{ alignSelf: 'stretch', alignItems: 'center' }}>
      <Label tone={resting ? 'accent' : 'muted'} numberOfLines={1} maxFontSizeMultiplier={TWO_LINE_TEXT_MAX} style={{ fontSize: 11, lineHeight: 12, fontVariant: ['tabular-nums'] }}>
        {resting ? formatRestClock(left) : formatRest(s.restSec)}
      </Label>
      {resting ? <RestBar endsAt={live!.endsAt} totalSec={live!.total} /> : null}
    </View>
  );
}

/**
 * A live rest's bar, like every countdown (ADR 0037): a rest that has just started fills up over
 * `motion.slow`, then empties smoothly to zero on the UI thread, timed from the rest's end, so it
 * never steps with the clock's text. Shown again mid-rest (a card reopened), it starts at what is
 * left; +/- seconds (a new end or length) ease from what it shows. The emptying is information,
 * not decoration, so it runs with the system's reduced motion on too.
 */
function RestBar({ endsAt, totalSec }: { endsAt: number; totalSec: number }) {
  const t = useTheme();
  const left = (now: number) => Math.max(0, Math.min(1, (endsAt - now) / (totalSec * 1000)));
  const shown = useSharedValue(left(Date.now()) < 1 - t.motion.slow / (totalSec * 1000) ? left(Date.now()) : 0);
  useEffect(() => {
    const now = Date.now();
    const total = totalSec * 1000;
    const slow = Math.max(0, Math.min(t.motion.slow, endsAt - now));
    const after = Math.max(0, (endsAt - now - slow) / total);
    shown.value = withSequence(
      withTiming(after, { duration: slow, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.Never }),
      withTiming(0, { duration: Math.max(0, endsAt - now - slow), easing: Easing.linear, reduceMotion: ReduceMotion.Never }),
    );
  }, [endsAt, totalSec, shown, t.motion.slow]);
  // Scaled from its left edge, not resized: a rest's bar moves on every frame for its whole length,
  // and a transform is drawn by the view itself, where a width would lay out the screen each frame.
  // The bar has square ends, so scaling never squashes a corner.
  const bar = useAnimatedStyle(() => ({ transform: [{ scaleX: Math.min(1, shown.value) }] }));
  return (
    <View style={{ alignSelf: 'stretch', marginHorizontal: t.space.xs, height: t.effects.rail / 2, backgroundColor: t.colors.line }}>
      <Animated.View style={[{ height: '100%', backgroundColor: t.colors.accent, transformOrigin: 'left' }, bar]} />
    </View>
  );
}
