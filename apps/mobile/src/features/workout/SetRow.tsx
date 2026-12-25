import { memo, useEffect, useMemo } from 'react';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { Pressable, View } from 'react-native';
import { UNITS, inSentence, setName, setType, withAlpha, type MetricId, type ResolvedUnits, type SetTypeId, type UnitId, type WorkoutExercise, type WorkoutSet } from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { Checkbox } from '../../ui/Checkbox';
import { CELL_H, FIXED_TEXT_MAX, TWO_LINE_TEXT_MAX } from '../../ui/cellSize';
import { Dimmed } from '../../ui/focus/FocusDim';
import { useDialog } from '../../ui/dialog/DialogHost';
import { NumberCell, cellText } from '../../ui/NumberCell';
import { SwipeToDelete } from '../../ui/SwipeToDelete';
import { useAnchoredPicker } from '../../ui/picker/useAnchoredPicker';
import { Body, Label } from '../../ui/Text';
import { LiveMark } from '../../ui/AgentEdit';
import { planFields } from '../live/fields';
import { usePlanEditor } from './PlanContext';
import { columnLabel, columnTitle, formatRest, formatRestClock, unitChoices, unitFor } from './format';
import { HoldMenuTrigger, holdMenuActions } from '../../ui/holdmenu/HoldMenu';
import { setTypeMark } from '../../ui/SetMark';
import { useNow } from '../../lib/useNow';
import { perfLap, perfStart } from '../../lib/perf';
import { finishTimedSet } from './setTiming';
import { useRestAfter, workoutTimer } from './timer';
import type { PlanActions } from './planEdits';
import { SetOptionsSheet } from './SetOptionsSheet';
import { haptic } from '../../lib/haptics';
import { useUserScope } from '../../user/UserScope';
import { useStore } from 'zustand';
import { Medal, MEDAL_NAMES } from '../../ui/Medal';
import { NO_LIVE_RECORDS } from '../performance/live';
import { SetPerformanceSheet } from '../performance/SetPerformance';

/** Set number and checkbox are squares the height of a cell; one gap between everything in a row. */
export const INDEX_W = CELL_H;
export const CHECK_W = CELL_H;
export const ROW_GAP = 8;

/** The column after the values: the tick, in a live workout only. */
export const hasEndColumn = (ed: ReturnType<typeof usePlanEditor>) => ed.mode === 'live';

/** Column title; tapping it switches the unit for this exercise (kg ↔ lb), when it can be edited and there's a choice. */
export function ColumnHeader({ metric: m, exercise: e, units, actions: a }: { metric: MetricId; exercise: WorkoutExercise; units: ResolvedUnits; actions: PlanActions | null }) {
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

export const SetRow = memo(function SetRow({ label, set: s, exercise: e, units, order, hidden, last, endColumn, onDone, restDefault }: SetRowProps) {
  const t = useTheme();
  const ed = usePlanEditor();
  const a = ed.actions;
  const dialog = useDialog();
  const { library, activeWorkout } = useUserScope();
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
      // Ticking the set that is being timed stops its clock: the time on it is what was done.
      if (workoutTimer.get()?.set?.setId === s.id && finishTimedSet(activeWorkout)) return;
      perfStart(`tick:${s.id}`);
      haptic('tick');
      live.complete(e.id, s.id);
      perfLap(`tick:${s.id}`, 'tick: store updated');
      // The set's rest starts the moment it is ticked; it replaces whatever timer was running but a set's own clock.
      if (s.restSec) workoutTimer.rest(live.workoutId, s.restSec, { exerciseId: e.id, setId: s.id });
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
    // This row doesn't redraw for its neighbours, so the exercise as it is now comes from the plan: its sets name this one.
    const now = ed.exercises?.().find((x) => x.id === e.id) ?? e;
    if (a) dialog.sheet((close) => <SetOptionsSheet exercise={now} set={s} actions={a} performance={performance} counted={library.counted()} close={close} restDefault={restDefault} />);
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
                borderRadius: t.radius.field,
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
                  borderRadius: t.radius.field,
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
