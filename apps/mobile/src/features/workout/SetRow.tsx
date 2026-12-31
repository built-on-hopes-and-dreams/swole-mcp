import { memo, useEffect, useMemo, useRef } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { UNITS, inSentence, setName, setType, type MetricId, type ResolvedUnits, type SetTypeId, type UnitId, type WorkoutExercise, type WorkoutSet } from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { Checkbox } from '../../ui/Checkbox';
import { CELL_H, FIXED_TEXT_MAX, TWO_LINE_TEXT_MAX, WELL_H, WELL_SLOP } from '../../ui/cellSize';
import { glassRow } from '../../ui/energy';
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
import { SetMedia } from '../media/AddMedia';
import { SetPerformanceSheet } from '../performance/SetPerformance';

/** The set number's column, which the cards' and the header's own first column lines up with; the check is as wide as it is high; one gap between everything in a row. */
export const INDEX_W = CELL_H;
export const CHECK_W = WELL_H;
export const ROW_GAP = 8;
/** The rim of glass around a row's cells: with it, the round check sits in the row's round end as one shape. */
export const ROW_RIM = 3;
export const ROW_H = WELL_H + 2 * ROW_RIM;
/** Between two sets. What can be tapped in a row reaches to the middle of it. */
export const SET_GAP = WELL_SLOP.top + WELL_SLOP.bottom - 2 * ROW_RIM;
/** So a row of one line is a pill, and one with a note keeps the same corners. */
const ROW_RADIUS = ROW_H / 2;

/** How much the set box's two lines grow with the phone's text: a cap on the letters alone would let their lines grow past the row. */
const useTwoLineScale = () => Math.min(useWindowDimensions().fontScale, TWO_LINE_TEXT_MAX);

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
  /** Live: called once this set's tick is saved (auto-advance decides what follows). */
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
  const grown = useTwoLineScale();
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

  // A second tap before the first is saved and drawn would tick it again, and start its rest over.
  const ticking = useRef(false);
  const toggle = async () => {
    if (!live) return;
    if (!locked) {
      if (ticking.current) return;
      // Ticking the set that is being timed stops its clock: the time on it is what was done.
      if (workoutTimer.get()?.set?.setId === s.id && finishTimedSet(activeWorkout)) return;
      perfStart(`tick:${s.id}`);
      haptic('tick');
      // What follows the tick reads the workout with it in, so it waits for the save.
      ticking.current = true;
      void live
        .complete(e.id, s.id)
        .then((saved) => (saved ? onDone() : workoutTimer.cancelRestFor(s.id)))
        .finally(() => {
          ticking.current = false;
        });
      perfLap(`tick:${s.id}`, 'tick: store updated');
      // The set's rest starts the moment it is ticked; it replaces whatever timer was running but a set's own clock.
      if (s.restSec) workoutTimer.rest(live.workoutId, s.restSec, { exerciseId: e.id, setId: s.id });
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
    // Every set done in the running workout has a Performance tab, ranked or not.
    const performance = live && s.doneAt ? { records: live.records, units } : undefined;
    // This row doesn't redraw for its neighbours, so the exercise as it is now comes from the plan: its sets name this one.
    const now = ed.exercises?.().find((x) => x.id === e.id) ?? e;
    if (a) dialog.sheet((close) => <SetOptionsSheet exercise={now} set={s} actions={a} performance={performance} counted={library.counted()} media={ed.media} close={close} restDefault={restDefault} />);
    else if (viewRanks || share)
      dialog.sheet((close) => <SetPerformanceSheet exercise={e} type={s.type} label={label} ranks={viewRanks ?? []} units={units} close={close} media={ed.media && <SetMedia engine={ed.media.engine} target={{ workoutId: ed.media.workoutId, exerciseInstanceId: e.id, setId: s.id }} close={close} />} onShare={share && (() => close(share))} />);
  };
  // Your own finished set can be shared from its detail, ranked or not (ADR 0029).
  const share = ed.mode === 'view' && s.doneAt && ed.share ? () => ed.share!.set(e.id, s.id) : undefined;
  const opens = !!a || !!viewRanks || !!share;

  const row = (
    <LiveMark field={planFields(ed.plan).set(s.id)} active={!hidden} radius={ROW_RADIUS}>
      <Dimmed owner={s.id}>
        {/* A raised pill of glass, the note in it too; green once the set is done (ADR 0082). */}
        <View style={[glassRow(t, ROW_RADIUS, locked ? t.colors.done : undefined), { padding: ROW_RIM - t.effects.hairline }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: ROW_GAP }}>
          {/* Set box (ADR 0039, look restored in 0040): one plain button, as the set number always
              looked, holding the set's number or letter in its type's colour and, under it, the
              rest after the set: two lines, so it has the row's whole height. Tap for the set's options (type, rest, note); hold and slide for
              its type. */}
          <View style={{ width: INDEX_W, height: ROW_H, marginVertical: -ROW_RIM }}>
            <HoldMenuTrigger items={typeItems} value={s.type} title={`${setName(s.type, label)}: type`} onSelect={pickType} enabled={!!a && typeItems.length > 1}>
              <Pressable
                onPress={openOptions}
                // In a finished workout, a hold goes straight to sharing a set of your own (ADR 0029).
                onLongPress={share}
                disabled={!opens}
                hitSlop={{ top: SET_GAP / 2, bottom: SET_GAP / 2, left: 8, right: 4 }}
                accessibilityRole={opens ? 'button' : 'text'}
                accessibilityLabel={`${setName(s.type, label)}${medal ? `, ${MEDAL_NAMES[medal]} medal` : ''}${s.restSec ? `, rest ${formatRest(s.restSec)}` : ''}${a ? '. Options' : opens ? '. Performance' : ''}`}
                {...(a && typeItems.length > 1 ? holdMenuActions(typeItems, pickType) : {})}
                style={{
                  height: ROW_H,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {({ pressed }) => (
                  <>
                    {/* As high as the wells beside it, so its round end shares the row's centre. */}
                    {pressed ? <View style={{ position: 'absolute', left: 0, right: 0, top: ROW_RIM, bottom: ROW_RIM, borderRadius: t.radius.field, backgroundColor: t.colors.line }} /> : null}
                    <Body weight="700" numberOfLines={1} allowFontScaling={false} style={{ color: typeColor, fontSize: t.type.body * grown, lineHeight: 17 * grown }}>
                      {label}
                    </Body>
                    {s.restSec ? <RestLine workoutId={ed.mode === 'live' ? ed.live?.workoutId : undefined} set={s} /> : null}
                    {medal ? (
                      <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', top: s.restSec ? ROW_RIM : 0, bottom: s.restSec ? undefined : 0, right: -4, justifyContent: 'center' }}>
                        <Medal rank={medal} size={15} />
                      </View>
                    ) : null}
                  </>
                )}
              </Pressable>
            </HoldMenuTrigger>
          </View>
          {e.metrics.map((m, mi) => {
            const unit = unitFor(m, e, units);
            if (!a)
              return (
                <View key={m} style={{ flex: 1, height: WELL_H, alignItems: 'center', justifyContent: 'center' }}>
                  <Body weight="700" style={{ fontSize: t.type.cardValue, lineHeight: 20, fontVariant: ['tabular-nums'] }} numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX}>
                    {s.values[m] == null ? '–' : cellText(s.values[m], unit)}
                  </Body>
                </View>
              );
            return (
              <NumberCell
                well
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
              <Checkbox checked={locked} onPress={toggle} label={`${setName(s.type, label)} done`} size={WELL_H} tone="done" round hitSlop={{ ...WELL_SLOP, right: 12 }} />
            </View>
          ) : null}
        </View>
        {s.note ? (
          <Pressable onPress={openOptions} disabled={!opens} accessibilityRole={opens ? 'button' : 'text'} hitSlop={{ bottom: WELL_SLOP.bottom }} style={{ marginLeft: INDEX_W + ROW_GAP, marginRight: CHECK_W + ROW_GAP, paddingBottom: ROW_RIM }}>
            <Body tone="muted" numberOfLines={2} accessibilityLabel={`Note: ${s.note}`} style={{ fontSize: t.type.detail, lineHeight: 17 }}>
              {s.note}
            </Body>
          </Pressable>
        ) : null}
        </View>
      </Dimmed>
    </LiveMark>
  );

  return (
    <>
      {a ? (
        <SwipeToDelete
          radius={ROW_RADIUS}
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
      {last ? null : <View style={{ height: SET_GAP }} />}
    </>
  );
}, sameRow);

/**
 * The rest after a set, under its number in the set box: the planned time, or while resting (live)
 * the time left in the accent. Part of the set box; the rest is changed in
 * the set's options.
 */
function RestLine({ workoutId, set: s }: { workoutId: string | undefined; set: WorkoutSet }) {
  const t = useTheme();
  const grown = useTwoLineScale();
  // Only the live workout has a running rest (a template shares its set ids with workouts from it).
  const live = useRestAfter(workoutId, s.id);
  const now = useNow(1000, live?.endsAt ?? null);
  const left = live ? Math.max(0, (live.endsAt - now) / 1000) : 0;
  const resting = live !== null && left > 0;
  return (
    <View pointerEvents="none" style={{ alignSelf: 'stretch', alignItems: 'center' }}>
      <Label tone={resting ? 'accent' : 'muted'} numberOfLines={1} allowFontScaling={false} style={{ fontSize: t.type.tiny * grown, lineHeight: t.type.tiny * grown, fontVariant: ['tabular-nums'] }}>
        {resting ? formatRestClock(left) : formatRest(s.restSec)}
      </Label>
    </View>
  );
}
