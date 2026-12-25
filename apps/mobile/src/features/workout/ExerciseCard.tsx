import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import Animated, { FadeIn, FadeOut, LayoutAnimationConfig, useSharedValue } from 'react-native-reanimated';
import { Pressable, View, type ViewStyle } from 'react-native';
import { router } from 'expo-router';
import { progressionStepName, setLabels, withAlpha, type ResolvedUnits, type WorkoutExercise } from '@swole/shared';
import { Glyph, useTheme, type Theme } from '../../theme/ThemeProvider';
import { IconAction } from '../../ui/IconAction';
import { CELL_H, FIXED_TEXT_MAX } from '../../ui/cellSize';
import { Collapsible } from '../../ui/Collapsible';
import { IconButton } from '../../ui/IconButton';
import { Dimmed } from '../../ui/focus/FocusDim';
import { CountBadge } from '../../ui/CountBadge';
import { useDialog } from '../../ui/dialog/DialogHost';
import { NoteField } from '../../ui/NoteField';
import { useAnchoredPicker } from '../../ui/picker/useAnchoredPicker';
import { SupersetSheet } from './SupersetSheets';
import { ReorderHandle } from '../../ui/reorder/Reorder';
import { useRevealAbovePad } from '../../ui/keypad/KeypadScrollView';
import { cardLook } from '../../ui/energy';
import { inner } from '../../ui/nest';
import { Body, Label } from '../../ui/Text';
import { Skeleton } from '../../ui/Skeleton';
import { LiveMark } from '../../ui/AgentEdit';
import { AgentField } from '../live/AgentField';
import { planFields } from '../live/fields';
import { usePlanEditor } from './PlanContext';
import { DEFAULT_REST_SEC, REST_MAX_SEC, formatRest, setsLabel } from './format';
import { useExercisePref } from '../exercises/catalog';
import { styleOf, typeName } from '../exercises/progression';
import { useDurationPopover } from '../../ui/duration/DurationPopover';
import { CHECK_W, ColumnHeader, INDEX_W, ROW_GAP, SetRow, hasEndColumn } from './SetRow';
import { haptic } from '../../lib/haptics';
import { TimeSetAction } from './TimeSetAction';

/**
 * Each exercise is its own panel (ADR 0045): a rounded surface a little in from the screen edge, so
 * cards read as cards and the gap between them separates exercises. The outline says where the card
 * stands: none when closed, brighter when open, green once every set is done. Corners follow the
 * set rows inside (row radius plus the padding around them).
 */
export function cardPanel(t: Theme, state: 'closed' | 'open' | 'complete'): ViewStyle {
  return {
    marginHorizontal: t.space.xs,
    ...cardLook(t),
    borderWidth: t.effects.stroke,
    borderColor: state === 'complete' ? withAlpha(t.colors.done, t.effects.typeBox.border) : state === 'open' ? t.colors.edge : 'transparent',
  };
}
/** A card's header, which opens it: the press highlight runs its full width and keeps the card's top corners (all four while it is closed). */
export const cardHeader = (t: Theme, open: boolean, pressed: boolean): ViewStyle => ({
  flexDirection: 'row',
  alignItems: 'center',
  gap: ROW_GAP,
  paddingVertical: t.space.sm,
  paddingHorizontal: t.space.sm,
  borderTopLeftRadius: t.radius.lg,
  borderTopRightRadius: t.radius.lg,
  borderBottomLeftRadius: open ? 0 : t.radius.lg,
  borderBottomRightRadius: open ? 0 : t.radius.lg,
  backgroundColor: pressed ? t.colors.raised : 'transparent',
});

/** A quiet outline button across the card: the sets are what the card is about, not adding one. */
export function AddRow({ label, onPress }: { label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Dimmed>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        style={({ pressed }) => ({
          height: CELL_H,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: t.space.xs,
          borderCurve: 'continuous',
          borderRadius: inner(t.radius.lg, t.space.sm + t.effects.stroke),
          borderWidth: t.effects.stroke,
          borderColor: t.colors.edge,
          backgroundColor: pressed ? t.colors.raised : 'transparent',
        })}
      >
        <Glyph name="plus" size={12} color={t.colors.inkMuted} />
        <Label tone="muted" numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX}>{label}</Label>
      </Pressable>
    </Dimmed>
  );
}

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
  onToggle: (ids: readonly string[], collapsingBy: number) => void;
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
      message: `${e.name} and its ${setsLabel(e.sets)} leave this ${live ? 'workout' : 'template'}.`,
      confirmLabel: 'Remove',
      tone: 'danger',
    });
    if (yes) a?.removeExercise(e.id);
  };

  const more = useAnchoredPicker();
  const superset = () =>
    dialog.sheet((close) => <SupersetSheet exercises={ed.exercises!()} from={e.id} actions={a!} onAddNew={() => ed.addTo!(e.id)} close={close} />);

  const header = (
    <Pressable
      onPress={() => {
        haptic('card');
        onToggle([e.id], open ? bodyH.value : 0);
      }}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={live ? `${e.name}, ${done} of ${e.sets.length} sets done` : `${e.name}, ${setsLabel(e.sets)}`}
      accessibilityHint={a ? 'Hold 1 second, then drag, to reorder' : undefined}
      style={({ pressed }) => cardHeader(t, open, pressed)}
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
      {live ? <CountBadge done={done} total={e.sets.length} open={open} /> : <CountBadge label={setsLabel(e.sets)} open={open} />}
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
            // Icon-only actions, left to right from the title's left edge; hold one to see its name. What is done
            // to the exercise itself, seldom, is in the menu at their end, in words.
            <Dimmed style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm, paddingLeft: INDEX_W + ROW_GAP, zIndex: 1 }}>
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
              <TimeSetAction exercise={e} bodyHeight={() => bodyH.value} />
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
                      onSelect: (v) => (v === 'replace' ? ed.replace!(e.id) : void remove()),
                    })
                  }
                />
              </View>
            </Dimmed>
          ) : ed.share ? (
            <View style={{ flexDirection: 'row', gap: t.space.sm, paddingLeft: INDEX_W + ROW_GAP, zIndex: 1 }}>
              <IconAction glyph="share" label="Share this exercise" onPress={() => ed.share!.exercise(e.id)} />
            </View>
          ) : null}

          <RuleLine exercise={e} />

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
            <AddRow label="Add set" onPress={() => a.addSet(e.id)} />
          ) : null}
        </View>
      </Collapsible>
    </View>
  );
});
