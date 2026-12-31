import { useEffect, useRef, type ComponentRef, type ReactNode } from 'react';
import type { SharedValue } from 'react-native-reanimated';
import { Pressable, View, type ViewStyle } from 'react-native';
import type { FieldMark } from '../../data/marks';
import type { WorkoutSet } from '@swole/shared';
import { haptic } from '../../lib/haptics';
import { Glyph, useTheme, type Theme } from '../../theme/ThemeProvider';
import { LiveMark } from '../../ui/AgentEdit';
import { CELL_H, FIXED_TEXT_MAX } from '../../ui/cellSize';
import { Collapsible } from '../../ui/Collapsible';
import { CountBadge } from '../../ui/CountBadge';
import { useDialog } from '../../ui/dialog/DialogHost';
import { useDurationPopover } from '../../ui/duration/DurationPopover';
import { cardLook } from '../../ui/energy';
import { Dimmed } from '../../ui/focus/FocusDim';
import { IconAction } from '../../ui/IconAction';
import { useRevealAbovePad } from '../../ui/keypad/KeypadScrollView';
import { inner } from '../../ui/nest';
import { ReorderHandle } from '../../ui/reorder/Reorder';
import { Skeleton } from '../../ui/Skeleton';
import { Label } from '../../ui/Text';
import { REST_MAX_SEC, formatRest, setsLabel } from './format';
import { usePlanEditor } from './PlanContext';
import { INDEX_W, ROW_GAP } from './SetRow';

/**
 * Each exercise is its own panel (ADR 0045): a rounded surface a little in from the screen edge, so
 * cards read as cards and the gap between them separates exercises. Never outlined: a card whose sets are all
 * done is known by its count and its green rows.
 */
function cardPanel(t: Theme): ViewStyle {
  return {
    marginHorizontal: t.space.xs,
    ...cardLook(t),
    borderWidth: t.effects.stroke,
    borderColor: 'transparent',
  };
}
/** A card's header, which opens it: the press highlight runs its full width and keeps the card's top corners (all four while it is closed). */
const cardHeader = (t: Theme, open: boolean, pressed: boolean): ViewStyle => ({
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

/** A text button across the card's foot. It takes the touches of the space around it too. */
export function AddRow({ label, onPress }: { label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Dimmed style={{ marginTop: -t.space.xs, marginBottom: -t.space.sm }}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        style={({ pressed }) => ({
          height: CELL_H + t.space.xs + t.space.sm,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: t.space.xs,
          borderCurve: 'continuous',
          borderRadius: inner(t.radius.lg, t.space.sm + t.effects.stroke),
          backgroundColor: pressed ? t.colors.raised : 'transparent',
        })}
      >
        <Glyph name="plus" size={t.type.kickerGlyph} color={t.colors.accent} />
        <Label tone="accent" numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX}>{label}</Label>
      </Pressable>
    </Dimmed>
  );
}

/** How far a card's content sits from the screen edge: its margin, outline and padding. Lines the header up with the cards (ADR 0033). */
export const cardContentInset = (t: Theme) => t.space.xs + t.effects.stroke + t.space.sm;


/** Cards to bring into view, by any of their exercises: one that auto-advance just opened, or (`first`) the one a link into the page is about, which then stands at its top. */
export interface Reveal {
  ids: readonly string[];
  first?: boolean;
}

/** What the two cards of a plan take from the list they stand in. */
export interface PlanCardProps {
  /** Position in the plan: orders the keypad's next/previous across cards. */
  index: number;
  open: boolean;
  /** `collapsingBy` = body height about to disappear (0 when opening), so the list can hold its scroll. */
  onToggle: (ids: readonly string[], collapsingBy: number) => void;
  /** Live: a set was just ticked; `bodyHeight` reads the open body's height (for the scroll hold). */
  onSetDone?: (id: string, bodyHeight: () => number) => void;
  /** This card is to be seen once it has opened: a new one each time. */
  reveal?: Reveal;
}

/**
 * A card of a plan, for one exercise or a superset: the header that opens it, is held to reorder it and says how far
 * it is, and its body. The first of `ids` is the one it is dragged by.
 */
export function PlanCard({ ids, name, asks, sets, mark, lead, title, bodyH, open, onToggle, reveal: shown, children }: Pick<PlanCardProps, 'open' | 'onToggle' | 'reveal'> & {
  ids: readonly string[];
  /** Its name for a screen reader. */
  name: string;
  /** What its sets ask for, said after them where it is written under its name. */
  asks: string;
  sets: readonly WorkoutSet[];
  /** The rows of an agent's changes that light its header, so a closed card shows them too. */
  mark: FieldMark | readonly FieldMark[];
  lead: ReactNode;
  title: ReactNode;
  /** The body's height, shared with what is inside. */
  bodyH: SharedValue<number>;
  children: ReactNode;
}) {
  const t = useTheme();
  const ed = usePlanEditor();
  const live = ed.mode === 'live';
  const done = sets.filter((s) => s.doneAt).length;
  const card = useRef<ComponentRef<typeof View>>(null);
  // Read when the time comes: a page laid out anew (the window's size, its header) is no reason to go there again.
  const now = useRevealAbovePad();
  const page = useRef(now);
  page.current = now;
  const settleMs = t.motion.base + 130;
  useEffect(() => {
    if (!shown) return;
    // After the open (and the collapse above it) settles, so the measured position is final.
    const id = setTimeout(() => shown.first ? page.current?.goTo(card.current) : page.current?.showBlock(card.current), settleMs);
    return () => clearTimeout(id);
  }, [shown, settleMs]);
  const header = (
    <Pressable
      onPress={() => {
        haptic('card');
        onToggle(ids, open ? bodyH.value : 0);
      }}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={live ? `${name}, ${done} of ${sets.length} sets done` : [name, setsLabel(sets), ed.brief && asks].filter(Boolean).join(', ')}
      accessibilityHint={ed.actions ? 'Hold 1 second, then drag, to reorder' : undefined}
      style={({ pressed }) => cardHeader(t, open, pressed)}
    >
      <View style={{ width: INDEX_W, alignItems: 'center' }}>{lead}</View>
      {title}
      {live ? <CountBadge done={done} total={sets.length} open={open} /> : <CountBadge label={setsLabel(sets)} open={open} />}
    </Pressable>
  );
  return (
    <View ref={card} collapsable={false} style={cardPanel(t)}>
      <LiveMark field={mark}>
        <Dimmed>{ed.actions ? <ReorderHandle id={ids[0]!}>{header}</ReorderHandle> : header}</Dimmed>
      </LiveMark>
      <Collapsible open={open} resize="spring" height={bodyH}>
        <View style={cardBody(t)}>{children}</View>
      </Collapsible>
    </View>
  );
}
const cardBody = (t: Theme): ViewStyle => ({ paddingHorizontal: t.space.sm, paddingBottom: t.space.sm, gap: t.space.sm });

/** Stand-in for a card while the screen opens (ADR 0003), with the real paddings, so the content lands where the skeleton was: a line per name and, for the card that will open, its body. */
export function PlanCardSkeleton({ names, children }: { names: number; children?: ReactNode }) {
  const t = useTheme();
  const { brief } = usePlanEditor();
  return (
    <View style={cardPanel(t)}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: ROW_GAP, padding: t.space.sm }}>
        <Skeleton width={INDEX_W} height={INDEX_W} style={{ borderRadius: INDEX_W / 2 }} />
        <View style={{ flex: 1, gap: t.space.xs }}>
          {Array.from({ length: names }, (_, i) => (
            <Skeleton key={i} width="70%" height={brief ? 22 + 17 : 22} />
          ))}
        </View>
        <Skeleton width={56} height={CELL_H} />
      </View>
      {children ? (
        <View style={cardBody(t)}>
          {children}
          <Skeleton width={2 * CELL_H} height={CELL_H} style={{ alignSelf: 'center' }} />
        </View>
      ) : null}
    </View>
  );
}

/** A card's actions: icons only, left to right from the title's left edge; hold one to see its name. */
export function CardIcons({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <Dimmed style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm, paddingLeft: INDEX_W + ROW_GAP, zIndex: 1 }}>{children}</Dimmed>;
}

/** One rest after every set or round. Where they all have the same one it shows on the icon; mixed or none shows no time. */
export function RestAction({ after, same, fallback, onSet }: { after: 'set' | 'round'; same: number | null; /** Where the dial opens without one. */ fallback: number; onSet: (sec: number | null) => void }) {
  const rest = useDurationPopover();
  return (
    <View ref={rest.ref} collapsable={false}>
      <IconAction
        glyph="timer"
        label={same ? `Rest ${formatRest(same)} after every ${after}` : `Rest after every ${after}`}
        badge={same ? formatRest(same) : undefined}
        active={same != null}
        onPress={() => rest.open({ value: same ?? undefined, fallback, maxSec: REST_MAX_SEC, secondStep: 5, onCommit: onSet, onClear: () => onSet(null), clearLabel: 'No rest' })}
      />
    </View>
  );
}

/** Asks, then takes an exercise out of the plan. */
export function useRemoveExercise() {
  const dialog = useDialog();
  const ed = usePlanEditor();
  return async (e: { id: string; name: string; sets: readonly WorkoutSet[] }) => {
    const yes = await dialog.confirm({
      title: 'Remove exercise?',
      message: `${e.name} and its ${setsLabel(e.sets)} leave this ${ed.mode === 'live' ? 'workout' : 'template'}.`,
      confirmLabel: 'Remove',
      tone: 'danger',
    });
    if (yes) ed.actions?.removeExercise(e.id);
  };
}
