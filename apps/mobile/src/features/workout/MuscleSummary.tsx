import { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { addWork, evenWork, muscleStimulus, stimulusByGroup, stimulusByMuscle, type MuscleGroupStimulus, sideText, type MuscleShare, type SideWork, type Workout } from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { accentFill } from '../../ui/energy';
import { Collapsible } from '../../ui/Collapsible';
import { draggedOffset, settledPage } from '../../ui/pages/settle';
import { Body, Kicker, Label } from '../../ui/Text';
import { useStatBasis } from '../exercises/catalog';
import { MuscleBody } from '../muscles/MuscleBody';
import { MuscleReadout } from '../muscles/MuscleReadout';
import type { Selection } from '../muscles/selection';

const PAGES = ['Muscles', 'Body'] as const;
/** Height of the 3D body on its page, px. */
const BODY_HEIGHT = 320;
const SPRING = { damping: 26, stiffness: 260, overshootClamping: true };

/**
 * Where the work went, or for one exercise (`muscles`, its catalogue shares: the exercise screen,
 * ADR 0040) where it goes, each group with its share of the whole. Two pages in the box itself,
 * swiped sideways:
 * 1. muscle groups (Chest, Back, …); tap a group for its muscles,
 * 2. the same work on the 3D body (ADR 0067), to turn and tap. A sideways drag that starts on the body
 *    turns it; one beside or under it, or a tap on the dots, goes back to the groups.
 * The header folds the whole box; its title is in the kicker style, like stat labels. Framed (the
 * default), the box has its own fill and corners; unframed, it is a row of a band that gives the
 * fill (the active workout's summary, ADR 0033).
 * Until `ready`, only the header shows and nothing is worked out: the muscle sums are the heavy
 * part, so a screen can hold them until its slide-in ends (ADR 0003).
 *
 * The pages slide on a gesture-handler pan that only claims horizontal drags (`activeOffsetX`,
 * `failOffsetY`), so a vertical scroll that starts on the box still scrolls the screen. Not a
 * nested horizontal ScrollView: on Android that made the screen's ScrollView jump after paging.
 */
export function MuscleSummary({
  workout,
  muscles,
  bodyMassKg = null,
  defaultOpen = true,
  title = 'Muscles worked',
  framed = true,
  ready = true,
}: (
  | { workout: Pick<Workout, 'exercises'>; muscles?: never; bodyMassKg: number | null }
  | { muscles: readonly MuscleShare[]; workout?: never; bodyMassKg?: never }
) & {
  defaultOpen?: boolean;
  /** First page's name: "Muscles it trains" for a template. */
  title?: string;
  /** False: no fill or corners of its own, for a band that gives them. */
  framed?: boolean;
  /** False: the header only, nothing worked out yet. */
  ready?: boolean;
}) {
  const t = useTheme();
  const [open, setOpen] = useState(defaultOpen);
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(0);
  const basis = useStatBasis();
  // Recomputed only when the exercises change, not on every render of the screen around it.
  const stimulus = useMemo((): Record<string, SideWork> => {
    if (!ready) return {};
    if (muscles) {
      const shares: Record<string, SideWork> = {};
      for (const m of muscles) shares[m.slug] = addWork(shares[m.slug], evenWork(m.share));
      return shares;
    }
    return muscleStimulus(workout, { ...basis, bodyMassKg });
  }, [ready, muscles, workout?.exercises, basis, bodyMassKg]); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = useMemo(() => stimulusByGroup(stimulus), [stimulus]);
  const work = useMemo(() => stimulusByMuscle(stimulus), [stimulus]);
  const [selection, setSelection] = useState<Selection | null>(null);
  // An exercise's groups read as shares of the whole ("Chest 62%"); a workout's only as bars.
  const total = muscles ? groups.reduce((n, g) => n + g.value, 0) : 0;
  const x = useSharedValue(0); // offset of the page strip
  const w = useSharedValue(0);
  const at = useSharedValue(0); // page index, UI thread copy
  const down = useSharedValue(0); // where the finger came down (SwipePages says why)
  // Each page's height as last laid out, and the box's height while it eases from one page's to
  // the other's after a swipe (-1 when the showing page sets it, in the flow).
  const pageH = useSharedValue<number[]>([0, 0]);
  const boxH = useSharedValue(-1);
  const measure = (i: number) => (e: { nativeEvent: { layout: { height: number } } }) => {
    const next = [...pageH.value];
    next[i] = e.nativeEvent.layout.height;
    pageH.value = next;
  };
  useEffect(() => {
    w.value = width;
    x.value = -at.value * width;
  }, [width, w, x, at]);

  const goTo = (target: number) => {
    'worklet';
    if (target !== at.value) {
      // The box eases from this page's height to the next one's, then the next one is in the flow.
      boxH.value = pageH.value[at.value]!;
      boxH.value = withSpring(pageH.value[target]!, SPRING, (finished) => {
        'worklet';
        if (finished) boxH.value = -1;
      });
    }
    at.value = target;
    x.value = withSpring(-target * w.value, SPRING);
    scheduleOnRN(setPage, target);
  };
  const pan = usePanGesture({
    enabled: open && width > 0,
    activeOffsetX: [-12, 12],
    failOffsetY: [-12, 12],
    onBegin: (e) => {
      'worklet';
      down.value = e.absoluteX;
    },
    onUpdate: (e) => {
      'worklet';
      x.value = draggedOffset({ at: at.value, count: PAGES.length, dragged: e.translationX, width: w.value });
    },
    onDeactivate: (e) => {
      'worklet';
      goTo(settledPage({ at: at.value, count: PAGES.length, dragged: e.absoluteX - down.value, velocity: e.velocityX, width: w.value }));
    },
  });
  const strip = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const box = useAnimatedStyle(() => ({ height: boxH.value < 0 ? 'auto' : boxH.value }));
  // The page showing sits in the flow at its place in the strip; the other, out of the flow, at its.
  const placed = (i: number) => (i === page ? { marginLeft: width * i } : { position: 'absolute' as const, top: 0, left: width * i });

  return (
    <View style={[{ overflow: 'hidden' }, framed ? { backgroundColor: t.colors.surface, borderRadius: t.radius.lg } : null]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <Pressable
        onPress={() => setOpen((v) => !v)}
        disabled={!ready}
        accessibilityRole="button"
        accessibilityState={{ expanded: open, disabled: !ready }}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: t.space.sm,
          paddingHorizontal: t.space.md,
          minHeight: 44,
          backgroundColor: pressed ? t.colors.raised : 'transparent',
        })}
      >
        <Glyph name="muscle" size={t.type.kickerGlyph} color={t.colors.inkMuted} />
        <Kicker tone="muted" style={{ flex: 1 }} numberOfLines={1}>
          {page === 0 ? title : 'Body'}
        </Kicker>
        {open ? <Dots page={page} onPress={() => scheduleOnUI(goTo, 1 - page)} /> : null}
        {/* Shown only once the box can open. */}
        {ready ? <Chevron open={open} /> : null}
      </Pressable>
      <Collapsible open={open} resize="instant">
        {width > 0 ? (
          <GestureDetector gesture={pan}>
            <Animated.View style={[{ overflow: 'hidden' }, box]}>
              {/* The page showing is in the layout flow and sets the box's height, so a group
                  opening inside it moves the page around it in the same frame (ADR 0045). The
                  other page is placed beside it, out of the flow, until it's the one showing; after
                  a swipe the box eases between the two pages' heights. */}
              <Animated.View style={[{ width: width * PAGES.length, flexDirection: 'row', alignItems: 'flex-start' }, strip]}>
                <View onLayout={measure(0)} style={[{ width, paddingHorizontal: t.space.md, paddingBottom: t.space.sm }, placed(0)]}>
                  {groups.length === 0 ? (
                    <Body tone="muted" style={{ fontSize: 14, paddingVertical: t.space.xs }}>
                      {muscles ? 'No muscles set.' : 'Finish a set and the muscles it hit show here'}
                    </Body>
                  ) : (
                    groups.map((g) => <GroupRow key={g.groupId} group={g} max={groups[0]!.value} total={total} />)
                  )}
                </View>
                <View onLayout={measure(1)} style={[{ width, paddingHorizontal: t.space.md, paddingBottom: t.space.md, gap: t.space.sm }, placed(1)]}>
                  {/* Only while its page shows: the body is the heavy one. */}
                  {page === 1 && open ? (
                    <MuscleBody work={work} selection={selection} onSelect={setSelection} height={BODY_HEIGHT} label={`3D body. ${title}: ${groups.slice(0, 3).map((g) => g.label).join(', ')}.`} />
                  ) : (
                    <View style={{ height: BODY_HEIGHT }} />
                  )}
                  <MuscleReadout work={work} selection={selection} onSelect={setSelection} none={muscles ? 'Not used' : 'Not worked'} />
                </View>
              </Animated.View>
            </Animated.View>
          </GestureDetector>
        ) : null}
      </Collapsible>
    </View>
  );
}

/** Which page is showing, one dot per page, the current one lit; a tap goes to the other. */
function Dots({ page, onPress }: { page: number; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={16}
      accessibilityRole="button"
      accessibilityLabel={`Page ${page + 1} of ${PAGES.length}. Show ${PAGES[1 - page]}`}
      style={{ flexDirection: 'row', gap: 4, padding: t.space.xs }}
    >
      {PAGES.map((p, i) => (
        <View key={p} style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: i === page ? t.colors.accent : t.colors.line }} />
      ))}
    </Pressable>
  );
}

/** "62%" of `total`, or nothing when there is no total (a workout's groups). */
const shareText = (v: number, total: number) => (total > 0 ? `${Math.round((v / total) * 100)}%` : null);

/** One group: name + bar; tap to show its muscles, each with its own bar. With a `total`, each also shows its share. */
function GroupRow({ group: g, max, total }: { group: MuscleGroupStimulus; max: number; total: number }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  // Named only where one side did more; even sides need no words.
  const uneven = sideText(g.work);
  return (
    <View>
      <Pressable
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={[g.label, shareText(g.value, total), uneven, `${g.muscles.length} muscles`].filter(Boolean).join(', ')}
        style={({ pressed }) => ({ paddingVertical: 6, gap: 4, opacity: pressed ? 0.6 : 1 })}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
          <Body weight="700" style={{ flex: 1, fontSize: 14 }} numberOfLines={1}>
            {g.label}
          </Body>
          {uneven ? <Label>{uneven}</Label> : null}
          {total > 0 ? <Label tone="ink">{shareText(g.value, total)}</Label> : null}
          <Chevron open={open} small />
        </View>
        <Bar pct={max > 0 ? g.value / max : 0} />
      </Pressable>
      <Collapsible open={open} resize="instant">
        <View style={{ paddingLeft: t.space.md, paddingBottom: 4, gap: 6 }}>
          {g.muscles.map((m) => (
            <View key={m.slug} style={{ gap: 3 }}>
              <View style={{ flexDirection: 'row', gap: t.space.sm }}>
                <Body tone="muted" style={{ flex: 1, fontSize: 13 }} numberOfLines={1}>
                  {m.label}
                </Body>
                {sideText(m.work) ? <Label>{sideText(m.work)}</Label> : null}
                {total > 0 ? <Label>{shareText(m.value, total)}</Label> : null}
              </View>
              <Bar pct={max > 0 ? m.value / max : 0} thin />
            </View>
          ))}
        </View>
      </Collapsible>
    </View>
  );
}

function Bar({ pct, thin }: { pct: number; thin?: boolean }) {
  const t = useTheme();
  const h = thin ? 4 : 6;
  return (
    // Data bars take the accent gradient (ADR 0032); the more worked, the stronger.
    <View style={{ height: h, borderRadius: h / 2, backgroundColor: t.colors.raised }}>
      <View style={{ height: h, borderRadius: h / 2, width: `${Math.max(4, pct * 100)}%`, ...accentFill(t), opacity: 0.45 + 0.55 * pct }} />
    </View>
  );
}

function Chevron({ open, small }: { open: boolean; small?: boolean }) {
  const t = useTheme();
  return (
    <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
      <Glyph name="chevron.down" size={small ? 10 : 12} color={t.colors.inkMuted} />
    </View>
  );
}
