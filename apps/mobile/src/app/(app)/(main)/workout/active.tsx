import { WorkoutMediaBlock } from '../../../../features/media/AddMedia';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { router } from 'expo-router';
import { AppState, Pressable, View } from 'react-native';
import { KeyboardController } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore, type StoreApi } from 'zustand';
import type { MyPrivacyResponse, ResolvedUnits, StatContext, Workout } from '@swole/shared';
import type { ActiveWorkoutStore } from '../../../../features/workout/active';
import { useUserScope } from '../../../../user/UserScope';
import { useStatBasis, type StatBasis } from '../../../../features/exercises/catalog';
import { useProfile } from '../../../../features/profile/data';
import { useActiveWorkout, useWorkoutActions } from '../../../../features/workout/hooks';
import { PlanCards, cardKeys, usePlanCards, useReorderRow } from '../../../../features/workout/PlanCards';
import { AudienceChoice } from '../../../../features/social/WorkoutSharing';
import { usePrivacy } from '../../../../features/social/data';
import { useLiveValue } from '../../../../lib/useLiveValue';
import { SheetTitle } from '../../../../ui/SheetTitle';
import { PlanEditorProvider, type PlanEditor } from '../../../../features/workout/PlanContext';
import { allSetsDone, applyAdvance, createAutoAdvance, type Advance } from '../../../../features/workout/autoAdvance';
import { finishTimedSet, onTimedSet } from '../../../../features/workout/setTiming';
import { PerfProfiler } from '../../../../lib/PerfProfiler';
import { pageCovered } from '../../../../ui/backdrop/layers';
import { rowHeld } from '../../../../ui/heldRow';
import { keypad } from '../../../../ui/keypad/keypadState';
import { cardContentInset } from '../../../../features/workout/ExerciseCard';
import { INDEX_W, ROW_GAP } from '../../../../features/workout/SetRow';
import { CLOCK_MIN_SCALE, HEADER_TEXT_MAX } from '../../../../features/workout/headerClock';
import { useWorkoutTimer } from '../../../../features/workout/timer';
import { timedSec } from '../../../../features/workout/timerRun';
import { WorkoutTimer } from '../../../../features/workout/WorkoutTimer';
import { WorkoutTitleInput } from '../../../../features/workout/WorkoutTitleInput';
import { useShake } from '../../../../ui/useShake';
import Animated from 'react-native-reanimated';
import type { ComponentProps, ComponentRef } from 'react';
import type { TextInput } from 'react-native';
import { durationOf, workoutStats } from '../../../../features/workout/format';
import { WorkoutSummary } from '../../../../features/workout/WorkoutSummary';
import { useClockValue, useNow } from '../../../../lib/useNow';
import { useTransitionReady } from '../../../../lib/useTransitionReady';
import { KeypadScrollView } from '../../../../ui/keypad/KeypadScrollView';
import { Dimmed, FocusDimProvider } from '../../../../ui/focus/FocusDim';

import { Glyph, useTheme } from '../../../../theme/ThemeProvider';
import { GhostButton } from '../../../../ui/Button';
import { Chip } from '../../../../ui/Chip';
import { useDialog } from '../../../../ui/dialog/DialogHost';
import { useAnchoredPicker } from '../../../../ui/picker/useAnchoredPicker';
import { SlideToConfirm } from '../../../../ui/SlideToConfirm';
import { ReorderProvider } from '../../../../ui/reorder/Reorder';
import { StatStrip } from '../../../../ui/StatStrip';
import { glow } from '../../../../ui/energy';
import { Body, Display, Kicker } from '../../../../ui/Text';
import { MEDAL_NAMES, Medal } from '../../../../ui/Medal';
import { useLiveRecordCount } from '../../../../features/performance/hooks';
import { useRecordNotices } from '../../../../features/performance/useRecordNotices';

/**
 * The active workout. Fixed header (duration, stopwatch, End); everything else scrolls.
 * All state lives in the local active-workout store (saved on every change); nothing waits on
 * the network.
 */
export default function ActiveWorkout() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const ready = useTransitionReady();
  const live = useActiveWorkout((s) => s.workout);
  // A start in flight whose template the phone lacks (the command will say why): nothing to show yet.
  // Finishing (or cancelling) empties the store a moment before this screen is replaced: keep
  // showing the last workout until then, never a "No workout running" flash. Opening the screen
  // with nothing running still says so.
  const last = useRef(live);
  if (live) last.current = live;
  const leaving = !live && last.current !== null;
  const w = live ?? last.current;
  const { profile, units: rawUnits } = useProfile();
  const basis = useStatBasis();
  const units = useMemo(() => rawUnits, [JSON.stringify(rawUnits)]); // eslint-disable-line react-hooks/exhaustive-deps
  // Cards open independently: opening one never moves another, so the tapped header stays put.
  const { openIds, setOpenIds, toggle, hold } = usePlanCards(() => {
    const first = w?.exercises.find((e) => e.sets.some((s) => !s.doneAt))?.id;
    return first ? [first] : [];
  });
  const { reserve } = hold;
  const actions = useWorkoutActions();
  const scope = useUserScope();

  // Auto-advance (features/workout/autoAdvance.ts): finishing an exercise's last set lets the tick
  // play, then closes that card and opens the next with an open set, once the screen has been left alone for the pause.
  const openRef = useRef(openIds);
  openRef.current = openIds;
  const heights = useRef(new Map<string, () => number>());
  const [reveal, setReveal] = useState<{ ids: readonly string[]; n: number }>({ ids: [], n: 0 });
  const applyRef = useRef<(a: Advance) => void>(() => {});
  applyRef.current = (a) => {
    // The card reports its height under one of its exercises.
    const height = a.collapse.map((id) => heights.current.get(id)).find((h) => h);
    if (a.collapse.some((id) => openRef.current.has(id))) reserve(height?.() ?? 0);
    setOpenIds((cur) => applyAdvance(cur, a));
    if (a.open) setReveal((r) => ({ ids: a.open!, n: r.n + 1 }));
  };
  const [advance] = useState(() =>
    createAutoAdvance({
      read: () => scope.activeWorkout.getState().workout,
      busy: () => keypad.active() !== null || KeyboardController.isVisible() || pageCovered() || rowHeld(),
      apply: (a) => applyRef.current(a),
    }),
  );
  useEffect(() => {
    // Leaving the app mid-pause: move now, so coming back shows the next exercise.
    const sub = AppState.addEventListener('change', (st) => st !== 'active' && advance.flush());
    return () => {
      sub.remove();
      advance.dispose();
    };
  }, [advance]);
  // A field of another card is where the user went on: nothing opens or scrolls away from it.
  useEffect(
    () =>
      keypad.subscribePad(() => {
        const set = keypad.pad().group;
        const at = set && scope.activeWorkout.getState().workout?.exercises.find((e) => e.sets.some((s) => s.id === set));
        if (at) advance.opened([at.id]);
      }),
    [advance, scope],
  );
  const setDone = useCallback(
    (id: string, bodyHeight: () => number) => {
      heights.current.set(id, bodyHeight);
      advance.ticked(id);
    },
    [advance],
  );
  const toggleCard = useCallback(
    (ids: readonly string[], collapsingBy: number) => {
      if (!ids.some((id) => openRef.current.has(id))) advance.opened(ids);
      toggle(ids, collapsingBy);
    },
    [advance, toggle],
  );
  // A timed set writes itself down when its clock stops, wherever that was stopped (ADR 0071).
  useEffect(() => onTimedSet((set) => advance.ticked(set.exerciseId)), [advance]);
  const keys = useMemo(() => cardKeys(w?.exercises ?? NO_EXERCISES), [w?.exercises]);
  const renderRow = useReorderRow(w?.exercises ?? NO_EXERCISES, true);

  const workoutId = w?.id ?? '';
  const editor = useMemo<PlanEditor>(
    () => ({
      mode: 'live',
      plan: 'workout',
      actions,
      media: { engine: scope.engine, workoutId },
      live: { workoutId, complete: actions.completeSet, reset: actions.resetSet, timing: (id, height) => void heights.current.set(id, height), records: scope.liveRecords },
      replace: (id) => router.push({ pathname: '/workout/add', params: { replace: id } }),
      addTo: (id) => router.push({ pathname: '/workout/add', params: { superset: id } }),
      exercises: () => scope.activeWorkout.getState().workout?.exercises ?? NO_EXERCISES,
    }),
    [actions, workoutId, scope],
  );
  useRecordNotices(units);
  const records = useLiveRecordCount();

  // A start shows its workout on the frame it is tapped (or doesn't start): there is no blank frame to wait in.
  if (!w) return <NothingRunning />;

  const ctx = { ...basis, bodyMassKg: profile.bodyMassKg };
  const stats = workoutStats(w, ctx, units);

  return (
    <PerfProfiler id="workout">
    <PlanEditorProvider value={editor}>
    <ReorderProvider keys={keys} renderRow={renderRow} onMove={actions.moveExercise} action="reorder">
      <FocusDimProvider>
        <View
          // Bubbling touches (never the responder): cards keep still under a finger.
          onTouchStart={(e) => advance.down('finger', e.nativeEvent.touches.length === 1)}
          onTouchEnd={(e) => e.nativeEvent.touches.length === 0 && advance.up('finger')}
          onTouchCancel={() => advance.up('finger')}
          pointerEvents={leaving ? 'none' : 'auto'}
          style={{
            flex: 1,
          }}
        >
          <Header workout={w} units={units} topInset={insets.top} />
          {/* Set inputs use the app keypad; this keeps the focused one above it. */}
          <KeypadScrollView
            {...hold.scrollProps}
            onScroll={(e) => {
              hold.scrollProps.onScroll(e);
              advance.stirred();
            }}
            // A scroll takes the touch from the page: the finger is the list's until it lets go.
            onScrollBeginDrag={() => advance.down('scroll')}
            onScrollEndDrag={() => advance.up('scroll')}
            keyboardShouldPersistTaps="handled"
            // Cards keep a narrow margin of their own.
            contentContainerStyle={{
              paddingTop: t.space.md,
              paddingBottom: insets.bottom + t.space.xl,
              gap: t.space.md,
            }}
          >
            <Dimmed style={{ marginHorizontal: t.space.xs }}>
              <WorkoutSummary
                workout={w}
                stats={[
                  { label: 'Volume', value: stats.volume.text, icon: 'plate' },
                  {
                    label: 'PRs',
                    value: String(records.count),
                    icon: 'trophy',
                    tone: records.count > 0 ? 'accent' : 'ink',
                    lead: records.best
                      ? { mark: <Medal rank={records.best} />, label: `best ${MEDAL_NAMES[records.best].toLowerCase()} medal` }
                      : undefined,
                  },
                ]}
                bodyMassKg={profile.bodyMassKg}
                ready={ready}
              />
            </Dimmed>
            {/* The list's heading, its icon and Add lined up with the cards' content (ADR 0045). */}
            <Dimmed style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs, paddingHorizontal: cardContentInset(t) }}>
              <Glyph name="dumbbell" size={t.type.kickerGlyph} color={t.colors.accent} />
              <Kicker>Exercises</Kicker>
              <Kicker tone="muted" style={{ flex: 1 }}>{String(w.exercises.length)}</Kicker>
              <Chip label="Add" glyph="plus" accessibilityLabel="Add exercise" onPress={() => router.push('/workout/add')} />
            </Dimmed>
            <PlanCards
              exercises={w.exercises}
              units={units}
              openIds={openIds}
              onToggle={toggleCard}
              ready={ready}
              onSetDone={setDone}
              reveal={reveal}
              empty="Empty workout. Add your first exercise."
            />
            <Dimmed style={{ paddingHorizontal: cardContentInset(t) }}>
              <WorkoutMediaBlock engine={scope.engine} workoutId={w.id} bleed={cardContentInset(t)} />
            </Dimmed>
            <Dimmed style={{ paddingHorizontal: t.space.md }}>
              <WorkoutOptions />
            </Dimmed>
            {hold.spacer}
          </KeypadScrollView>
        </View>
      </FocusDimProvider>
    </ReorderProvider>
    </PlanEditorProvider>
    </PerfProfiler>
  );
}

const NO_EXERCISES: Workout['exercises'] = [];

/** Height of the header's two rows and every control in them. */
const BAR_H = 38;
/**
 * The header's left side copies an exercise card's row (ADR 0033): inset as far as a card's content,
 * the back button as wide as the card's info column, and the session time starting where the card
 * titles do.
 */
const BACK_W = INDEX_W;

/** `topInset`: the status bar's height; the panel's surface runs up under it. */
function Header({ workout: w, units, topInset }: { workout: Workout; units: ResolvedUnits; topInset: number }) {
  const t = useTheme();
  const dialog = useDialog();
  const { profile } = useProfile();
  const basis = useStatBasis();
  const scope = useUserScope();
  const actions = useWorkoutActions();
  // The end sheet stays open while privacy loads: it reads it live.
  const privacy = useLiveValue(usePrivacy().data);
  // Outline while any set is open; solid once every set is done (then End is the next step).
  const done = allSetsDone(w);

  const end = () =>
    dialog.sheet((close) => (
      <EndSheet
        store={scope.activeWorkout}
        workoutId={w.id}
        units={units}
        bodyMassKg={profile.bodyMassKg}
        basis={basis}
        privacy={privacy}
        onKeepGoing={() => close()}
        onEnded={(finish) =>
          close(async () => {
            // A set still being timed is done now.
            finishTimedSet(scope.activeWorkout);
            // Save first (finish_workout, one transaction on the phone), then swap this screen for the recap.
            const saved = await finish();
            if (saved)
              router.replace({
                pathname: '/workout/recap/[id]',
                params: { id: saved.id, fresh: '1' },
              });
          })
        }
      />
    ));

  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
  return (
    <View
      style={{
        // The back button sits over the cards' info column, the clock over their titles.
        paddingLeft: cardContentInset(t),
        paddingRight: t.space.md,
        paddingTop: topInset + t.space.sm,
        paddingBottom: t.space.sm,
        // Surface with a faint lime tint (ADR 0036).
        backgroundColor: t.colors.surface,
        backgroundImage: `linear-gradient(${t.colors.wash}, ${t.colors.wash})`,
        borderBottomWidth: 1,
        borderColor: t.colors.line,
      }}
    >
      {/* Two rows of one height (ADR 0065). First: back, the session clock, timer, End. The clock has what
          the buttons leave and shrinks to fit it (headerClock.render.test.tsx), so it never reaches them. Then the
          name, the full width. Each part dims on its own, so the name stays lit while it's edited. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: ROW_GAP, minHeight: BAR_H }}>
        <Dimmed>
          <Pressable
            onPress={back}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Home"
            style={({ pressed }) => ({
              width: BACK_W,
              height: BAR_H,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: t.radius.sm,
              backgroundColor: pressed ? t.colors.raised : 'transparent',
            })}
          >
            {/* The theme's down chevron, turned to point left. */}
            <View style={{ transform: [{ rotate: '90deg' }] }}>
              <Glyph name="chevron.down" size={20} color={t.colors.ink} />
            </View>
          </Pressable>
        </Dimmed>
        {/* The session clock, a small accent dot after it: the session is live. */}
        <Dimmed style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
          <SessionClock workout={w} size={t.type.stat} numberOfLines={1} maxFontSizeMultiplier={HEADER_TEXT_MAX} adjustsFontSizeToFit minimumFontScale={CLOCK_MIN_SCALE} style={{ flexShrink: 1 }} />
          <View accessibilityElementsHidden importantForAccessibility="no" style={{ width: t.space.sm, height: t.space.sm, borderRadius: t.radius.pill, backgroundColor: t.colors.accent, ...glow(t, 'sm') }} />
        </Dimmed>
        <Dimmed style={{ flexDirection: 'row', alignItems: 'center', gap: ROW_GAP }}>
          <WorkoutTimer workoutId={w.id} height={BAR_H} />
          <GhostButton label="End" tone="accent" solid={done} onPress={end} style={{ minHeight: BAR_H, paddingHorizontal: t.space.md }} />
        </Dimmed>
      </View>
      <Dimmed owner="workout-title">
        <WorkoutTitleInput value={w.name} onChange={actions.rename} spotlight="workout-title" row={BAR_H} />
      </Dimmed>
    </View>
  );
}

/**
 * The session's running time. Its own component, so the clock's tick each second re-renders this
 * text alone, not the header or the end sheet around it. Ticks on the session's own second grid
 * (from its start), and stops once the workout has ended.
 */
function SessionClock({ workout: w, ...display }: { workout: Pick<Workout, 'startedAt' | 'endedAt'> } & Omit<ComponentProps<typeof Display>, 'children' | 'tabular'>) {
  const now = useNow(1000, w.endedAt ? null : Date.parse(w.startedAt));
  return (
    <Display tabular {...display}>
      {durationOf(w, now)}
    </Display>
  );
}

/** "More" menu under the list. Holds Cancel workout now; room for more later. */
function WorkoutOptions() {
  const picker = useAnchoredPicker();
  const dialog = useDialog();
  const actions = useWorkoutActions();
  const cancel = async () => {
    const yes = await dialog.confirm({
      title: 'Cancel workout?',
      message: 'Everything logged in this workout is thrown away. This cannot be undone.',
      confirmLabel: 'Discard',
      cancelLabel: 'Keep training',
      tone: 'danger',
    });
    if (yes) {
      actions.cancel();
      router.dismissTo('/');
    }
  };
  return (
    <View ref={picker.ref} collapsable={false}>
      <GhostButton
        label="Workout options"
        glyph="more"
        onPress={() =>
          picker.open({
            label: 'Workout',
            options: [{ value: 'cancel', label: 'Cancel workout' }],
            tone: { cancel: 'danger' },
            onSelect: (v) => v === 'cancel' && cancel(),
          })
        }
      />
    </View>
  );
}

/** End confirmation: live summary (time keeps ticking) and a slide to make it final. */
function EndSheet({
  store,
  workoutId,
  units,
  bodyMassKg,
  basis,
  privacy: privacyStore,
  onKeepGoing,
  onEnded,
}: {
  /** Sheets render at the app root, outside the user scope: pass the store in. */
  store: ActiveWorkoutStore;
  workoutId: string;
  units: ResolvedUnits;
  bodyMassKg: number | null;
  basis: StatBasis;
  /** The account's privacy settings, for who sees the workout (undefined while they load). */
  privacy: StoreApi<{ value: MyPrivacyResponse | undefined }>;
  onKeepGoing: () => void;
  onEnded: (finish: () => Promise<Workout | null>) => void;
}) {
  const t = useTheme();
  const live = useStore(store, (s) => s.workout);
  // Keep showing the last state while the sheet slides away after finishing.
  const last = useRef(live);
  if (live) last.current = live;
  const w = last.current;
  const actions = store.actions;
  const privacy = useStore(privacyStore, (s) => s.value);
  const titleRef = useRef<ComponentRef<typeof TextInput>>(null);
  const { style: shakeStyle, shake } = useShake();
  const [missing, setMissing] = useState(false);
  // A set still getting into place has nothing to log yet.
  const run = useWorkoutTimer(workoutId);
  const timing = useClockValue(1000, (now) => !!run?.set && timedSec(run, now) > 0);
  if (!w || w.id !== workoutId) return null;
  const stats = workoutStats(w, { ...basis, bodyMassKg }, units);
  // What was ticked, whether or not its type counts in the totals.
  const sets = w.exercises.flatMap((e) => e.sets);
  const done = sets.filter((s) => s.doneAt).length;
  const left = sets.length - done - (timing ? 1 : 0);

  return (
    <View style={{ gap: t.space.md }}>
      <SheetTitle kicker="End workout" glyph="check" />
      <Animated.View style={shakeStyle}>
        <WorkoutTitleInput
          ref={titleRef}
          size={24}
          value={w.name}
          invalid={missing}
          onChange={(n) => {
            actions.rename(n);
            if (n.trim()) setMissing(false);
          }}
        />
      </Animated.View>
      <SessionClock workout={w} size={32} />
      <StatStrip
        stats={[
          { label: 'Sets', value: `${done}/${sets.length}` },
          { label: 'Volume', value: stats.volume.text },
          { label: 'Exercises', value: stats.exercises.text },
        ]}
      />
      {timing ? <Body tone="muted">The set you are timing is logged when you finish.</Body> : null}
      {left > 0 ? (
        <Body tone="muted">
          {left} unfinished {left === 1 ? 'set is' : 'sets are'} left out of the log.
        </Body>
      ) : null}
      {/* Who sees it is chosen here, as the workout is saved (ADR 0039). */}
      <AudienceChoice workout={w} privacy={privacy} onChange={(audience) => actions.setSharing(w.id, { audience })} />
      <SlideToConfirm
        label="Slide to finish"
        // No name, no save: shake the field and put the cursor in it.
        canConfirm={() => !!store.getState().workout?.name.trim()}
        onBlocked={() => {
          setMissing(true);
          shake();
          titleRef.current?.focus();
        }}
        onConfirm={() => onEnded(() => actions.finish())}
      />
      <GhostButton label="Keep going" onPress={onKeepGoing} />
    </View>
  );
}

function NothingRunning() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        flex: 1,
        paddingTop: insets.top + t.space.xl,
        paddingHorizontal: t.space.lg,
        gap: t.space.md,
      }}
    >
      <Display size={28}>No workout running</Display>
      <GhostButton label="Home" onPress={() => router.dismissTo('/')} />
    </View>
  );
}
