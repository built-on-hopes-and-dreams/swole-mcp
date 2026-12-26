import { createContext, use, useEffect, useLayoutEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { AccessibilityInfo, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { FLASH_MS, tagHolder, touches, type FieldMark, type LiveEdit } from '../data/marks';
import { useTheme } from '../theme/ThemeProvider';
import { usePlace } from './FormGroup';
import { accentFill, glow } from './energy';
import { Label } from './Text';

/**
 * How an agent's work shows on a screen (ADR 0030, data/marks.ts). A screen that shows one
 * document wraps it in AgentEditScope; each field, row or card that shows part of it is a
 * LiveMark naming the rows (and column) it shows. While an agent edits the document a thin bar sweeps along
 * the top with "<agent> is editing"; when the change lands, the parts it changed glow and fade,
 * and "<agent> edited" sits by the first of them for a few seconds (or in the top bar when no
 * marked part shows the change). With reduced motion nothing moves: the glow and the bar are
 * shown still, for the same time.
 */

/** "Claude edited", or "Claude added" for a change that made the document. */
const didWhat = (e: LiveEdit) => `${e.by} ${e.added ? 'added' : 'edited'}`;
/** The glow holds at its height for this share of FLASH_MS, then fades over the rest. */
const GLOW_HOLD = 1 / 3;
/** The "is editing" bar: its height, and the share of its width the bright part takes. */
const BAR_HEIGHT = 3;
const SWEEP = 1 / 3;
/** One sweep along the bar. */
const SWEEP_MS = FLASH_MS;
/** With reduced motion the bar stands still at this strength. */
const STILL_BAR = 0.5;
/** A tag's padding above and below its text. */
const TAG_PAD_Y = 2;

interface Mark {
  id: number;
  fields: readonly FieldMark[];
}
interface Marks {
  add(mark: Mark): void;
  remove(id: number): void;
}
interface Scope {
  shown: LiveEdit | null;
  editing: string | null;
  /** The mark that carries "<agent> edited": the first on screen that shows the change. */
  holder: number | null;
  /** The change no marked part shows: its tag goes in the top bar. */
  unplaced: boolean;
  marks: Marks | null;
}
const AgentEditContext = createContext<Scope>({ shown: null, editing: null, holder: null, unplaced: false, marks: null });
let nextMark = 1;
const NONE: readonly FieldMark[] = Object.freeze([]);
const NONE_MARKS: readonly Mark[] = Object.freeze([]);

/**
 * One document on screen. `editing` and `shown` come from useLiveMarkView; `what` names the
 * document for screen readers ("template"). The top bar sits at `inset` from the scope's top, or,
 * with `bar={false}`, wherever the screen puts an AgentEditTop.
 */
export function AgentEditScope({
  editing,
  shown,
  what,
  inset = 0,
  bar = true,
  announce = true,
  placed = NONE,
  style,
  children,
}: PropsWithChildren<{
  editing: string | null;
  shown: LiveEdit | null;
  what: string;
  /** Where the top bar sits from the top of the scope: the safe-area inset when the scope wraps a whole Screen. */
  inset?: number;
  /** 'thin': only the sweeping line while an agent edits, for a part too small for a label (a star). */
  bar?: boolean | 'thin';
  /** False when another scope on the screen speaks for the same document. */
  announce?: boolean;
  /** Fields of this document that another scope on the screen shows (the favourite star in a header). */
  placed?: readonly FieldMark[];
  style?: StyleProp<ViewStyle>;
}>) {
  // The marks on screen, in the order they registered. They register in layout effects, which
  // run before paint, so the tag is placed in the same frame as the change.
  const [list, setList] = useState<readonly Mark[]>(NONE_MARKS);
  const marks = useMemo<Marks>(
    () => ({ add: (m) => setList((l) => [...l, m]), remove: (id) => setList((l) => l.filter((m) => m.id !== id)) }),
    [],
  );
  const owners = list.flatMap((m) => m.fields.map(() => m.id));
  const at = shown ? tagHolder([...list.flatMap((m) => m.fields), ...placed], shown.changes) : null;
  // Two marks showing the same field (a stat shown twice): the first to register carries the tag.
  const holder = at === null ? null : (owners[at] ?? null);
  const unplaced = !!shown && at === null;
  const value = useMemo(() => ({ shown, editing, holder, unplaced, marks }), [shown, editing, holder, unplaced, marks]);
  useEffect(() => {
    if (shown && announce) AccessibilityInfo.announceForAccessibility(`${didWhat(shown)} this ${what}`);
  }, [shown?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (editing && announce) AccessibilityInfo.announceForAccessibility(`${editing} is editing this ${what}`);
  }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <AgentEditContext value={value}>
      <View style={style}>
        {children}
        {bar === 'thin' && editing ? <Shimmer /> : null}
        {bar === true ? <AgentEditTop top={inset} /> : null}
      </View>
    </AgentEditContext>
  );
}

/**
 * A part of the document on screen. `field` names the rows it shows (a table, the key values that pick
 * them, and the column when it shows one), or several when one part shows more than one field.
 * `active` false (a hidden row) takes it out of the running for the tag.
 */
export function LiveMark({
  field,
  active = true,
  style,
  radius,
  children,
}: PropsWithChildren<{ field: FieldMark | readonly FieldMark[]; active?: boolean; style?: StyleProp<ViewStyle>; /** Corner radius of what it marks; `radius.sm` when left out. */ radius?: number }>) {
  const { shown, marks, holder } = use(AgentEditContext);
  const fields: readonly FieldMark[] = Array.isArray(field) ? field : [field as FieldMark];
  const key = JSON.stringify(fields);
  const id = useRef(0);
  if (id.current === 0) id.current = nextMark++;
  useLayoutEffect(() => {
    if (!marks || !active) return;
    marks.add({ id: id.current, fields });
    return () => marks.remove(id.current);
  }, [marks, key, active]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!marks) return <View style={style}>{children}</View>;
  const lit = !!shown && shown.changes.some((c) => fields.some((f) => touches(f, c)));
  return (
    <View style={style}>
      {children}
      <Glow on={lit} change={shown?.key ?? 0} radius={radius} />
      {lit && holder === id.current ? <Tag text={didWhat(shown!)} /> : null}
    </View>
  );
}

/** A row that stands for a whole document in a list (a template, a routine): lights up as one. */
export function LiveRow({
  editing,
  shown,
  style,
  radius,
  children,
}: PropsWithChildren<{ editing: string | null; shown: LiveEdit | null; style?: StyleProp<ViewStyle>; /** Corner radius of the glow: the row's own (a card's), `radius.sm` when left out. */ radius?: number }>) {
  return (
    <View style={style}>
      {children}
      <Glow on={!!shown} change={shown?.key ?? 0} radius={radius} />
      {editing ? <Shimmer /> : null}
      {editing ? <Tag text={`${editing} is editing`} live /> : shown ? <Tag text={didWhat(shown)} /> : null}
    </View>
  );
}

/**
 * Where a document an agent is creating will appear in a list, until it lands (then its own row
 * glows with "<agent> added"): the sweeping line and "<agent> is adding <thing>" in the live accent
 * (ADR 0032). `thing` names one with its article ("a template", "an exercise").
 */
export function AddingRow({ by, thing, announce }: { by: string; thing: string; announce: boolean }) {
  const t = useTheme();
  const text = `${by} is adding ${thing}`;
  // Said once, by the screen in front (a screen under it in the stack shows the row too).
  useEffect(() => {
    if (announce) AccessibilityInfo.announceForAccessibility(text);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Animated.View
      entering={FadeIn.duration(t.motion.base)}
      exiting={FadeOut.duration(t.motion.base)}
      style={{ paddingVertical: t.space.md, alignItems: 'flex-start' }}
    >
      <Shimmer />
      <View style={{ paddingHorizontal: t.space.sm, paddingVertical: TAG_PAD_Y, borderRadius: t.radius.pill, ...accentFill(t), ...glow(t, 'md') }}>
        <Label tone="onAccent" style={{ fontWeight: '700' }}>{text}</Label>
      </View>
    </Animated.View>
  );
}

function Glow({ on, change, radius }: { on: boolean; change: number; radius?: number }) {
  const t = useTheme();
  const reduce = useReducedMotion();
  // The lit overlay's opacity: 0 off, 1 fully lit.
  const level = useSharedValue(0);
  const still = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Starts on each change it shows. It is not cut short when the change moves on (`on` false):
  // the fade it started runs to the end. A new change, or leaving the screen, stops it.
  useEffect(() => {
    if (!on) return;
    if (still.current) clearTimeout(still.current);
    cancelAnimation(level);
    if (reduce) {
      level.value = 1;
      still.current = setTimeout(() => (level.value = 0), FLASH_MS);
      return;
    }
    const hold = FLASH_MS * GLOW_HOLD;
    level.value = withSequence(withTiming(1, { duration: t.motion.fast }), withDelay(hold, withTiming(0, { duration: FLASH_MS - hold - t.motion.fast })));
  }, [on, change, reduce]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () => () => {
      if (still.current) clearTimeout(still.current);
      cancelAnimation(level);
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const style = useAnimatedStyle(() => ({ opacity: level.value }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: t.colors.accentSoft,
          borderWidth: t.effects.stroke,
          borderColor: t.colors.accent,
          borderRadius: radius ?? t.radius.sm,
          ...glow(t, 'md'),
        },
        style,
      ]}
    />
  );
}

/**
 * A small pill by a changed part (ADR 0032). "<agent> is editing" is live state: the accent
 * gradient with its glow. "<agent> edited" says what happened: outlined in the accent.
 */
function Tag({ text, live = false }: { text: string; live?: boolean }) {
  const t = useTheme();
  const grouped = usePlace() !== 'none';
  return (
    <Animated.View
      entering={FadeIn.duration(t.motion.base)}
      exiting={FadeOut.duration(t.motion.base)}
      pointerEvents="none"
      style={{
        position: 'absolute',
        // A group cuts off what stands out of its rows.
        top: grouped ? t.space.xxs : -t.space.xs,
        right: t.space.sm,
        paddingHorizontal: t.space.sm,
        paddingVertical: TAG_PAD_Y,
        borderRadius: t.radius.pill,
        ...(live ? { ...accentFill(t), ...glow(t, 'md') } : { backgroundColor: t.colors.raised, borderWidth: t.effects.stroke, borderColor: t.colors.accent }),
        zIndex: 2,
      }}
    >
      <Label tone={live ? 'onAccent' : 'accent'} numberOfLines={1} style={{ fontWeight: '700' }}>
        {text}
      </Label>
    </Animated.View>
  );
}

/** What a top bar shows for one document: who is editing it, or its last change where no part shows it. */
export interface AgentBarLine {
  editing: string | null;
  edited: LiveEdit | null;
}
const NONE_LINES: readonly AgentBarLine[] = Object.freeze([]);

/**
 * The bar along the top of a document while an agent edits it, and "<agent> edited" when no part
 * shows the change. Laid over the top of its parent, `top` down from it. `also` adds lines for a
 * document the screen shows with no scope of its own there (an exercise's settings, in its header,
 * on the tabs that don't show the settings).
 */
export function AgentEditTop({ top = 0, also = NONE_LINES }: { top?: number; also?: readonly AgentBarLine[] }) {
  const t = useTheme();
  const { editing, shown, unplaced } = use(AgentEditContext);
  const lines = [{ editing, edited: unplaced ? shown : null }, ...also].filter((l) => l.editing || l.edited);
  if (lines.length === 0) return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top, left: 0, right: 0, alignItems: 'center', gap: t.space.xs, zIndex: 3 }}>
      {lines.some((l) => l.editing) ? <Shimmer /> : null}
      {lines.map((l, i) => (
        <Animated.View
          key={i}
          entering={FadeIn.duration(t.motion.base)}
          exiting={FadeOut.duration(t.motion.base)}
          style={{
            marginTop: i === 0 ? t.space.xs : 0,
            paddingHorizontal: t.space.md,
            paddingVertical: t.space.xs,
            borderRadius: t.radius.pill,
            ...(l.editing ? { ...accentFill(t), ...glow(t, 'md') } : { backgroundColor: t.colors.raised, borderWidth: t.effects.stroke, borderColor: t.colors.accent }),
          }}
        >
          <Label tone={l.editing ? 'onAccent' : 'accent'} style={{ fontWeight: '700' }}>{l.editing ? `${l.editing} is editing` : didWhat(l.edited!)}</Label>
        </Animated.View>
      ))}
    </View>
  );
}

/** A thin bar with an accent gradient streak sweeping along it; with reduced motion, the whole bar stands still in the accent at STILL_BAR. */
function Shimmer() {
  const t = useTheme();
  const reduce = useReducedMotion();
  const [width, setWidth] = useState(0);
  const x = useSharedValue(0);
  useEffect(() => {
    if (reduce || !width) return;
    x.value = 0;
    x.value = withRepeat(withTiming(1, { duration: SWEEP_MS }), -1, false);
    return () => cancelAnimation(x);
  }, [reduce, width]); // eslint-disable-line react-hooks/exhaustive-deps
  const part = width * SWEEP;
  const sweep = useAnimatedStyle(() => ({ transform: [{ translateX: -part + x.value * (width + part) }] }));
  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ position: 'absolute', top: 0, left: 0, right: 0, height: BAR_HEIGHT, overflow: 'hidden', backgroundColor: reduce ? t.colors.accent : t.colors.line, opacity: reduce ? STILL_BAR : 1 }}
    >
      {reduce ? null : <Animated.View style={[{ width: part, height: BAR_HEIGHT, borderRadius: t.radius.pill, ...accentFill(t) }, sweep]} />}
    </View>
  );
}
