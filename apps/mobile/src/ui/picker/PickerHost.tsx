import { FIXED_TEXT_MAX, TWO_LINE_TEXT_MAX } from '../cellSize';
import { Fragment, createContext, use, useCallback, useEffect, useRef, useState, type PropsWithChildren, type ReactNode } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { Body, Label } from '../Text';
import { FIELD_PAD } from '../FieldFrame';
import { controlHeight } from '../nest';
import { chosenLook, panelLook } from './panel';
import { Backdrop } from '../backdrop/Backdrop';
import { SetMark } from '../SetMark';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PickerOption<V extends string = string> {
  value: V;
  label: string;
  /** Secondary text on the right (unit symbol, short hint). */
  detail?: string;
  /** A second line under the label, for a name that needs the row's whole width. */
  sub?: string;
  /** A coloured mark before the label (a set type's W, D, …). */
  mark?: { text: string; color: string };
  /** The part of the list it belongs to: its name stands above the first option of each part. */
  group?: string;
}

export interface PickerRequest<V extends string = string> {
  /** What is being chosen: the list's name for a screen reader. */
  label: string;
  /**
   * Where the field's name stands on the screen, to redraw it sharp over the dimmed app. Left out when no name stands
   * there (an icon, a chip, a mark, a tile): the list then shows only itself.
   */
  labelRect?: Rect;
  /** The field's name stands beside it (a row of a group), as body text. */
  beside?: boolean;
  /** The field's value box: the list opens over it, wider where its words need it. */
  anchor: Rect;
  options: readonly PickerOption<V>[];
  selected: V | null;
  /** Panel width when wider than the anchor (small column headers, icon buttons). */
  width?: number;
  /** Per-option tone (e.g. a red "Cancel workout"). */
  tone?: Partial<Record<V, 'danger'>>;
  onSelect: (value: V) => void;
  onClose: () => void;
}

/**
 * Anything else anchored on a field (duration wheels, …): the same layer (dimmed app, tap outside to
 * close, back, fade) around a panel the caller draws. `centerAt` is the y inside the panel that
 * lands on the anchor's vertical centre, so a wheel's selected row sits exactly where the value was.
 */
export interface PopoverRequest {
  anchor: Rect;
  width: number;
  height: number;
  centerAt: number;
  /** Opened from a form's field: at least as wide, its right edge on the field's. A cell's wheels stand centred on it. */
  field?: boolean;
  render: (close: (after?: () => void) => void) => ReactNode;
  /** Called the moment the layer starts closing (tap outside, back, or `close`), before the fade. */
  onClose: () => void;
}

type Open = <V extends string>(request: PickerRequest<V>) => void;
type OpenPopover = (request: PopoverRequest) => void;
const PickerContext = createContext<{ open: Open; popover: OpenPopover } | null>(null);
const useHost = () => {
  const h = use(PickerContext);
  if (!h) throw new Error('PickerHost is missing at the root');
  return h;
};
export const useOpenPicker = () => useHost().open;
export const useOpenPopover = () => useHost().popover;

type Layer = { id: number; kind: 'list'; request: PickerRequest } | { id: number; kind: 'popover'; request: PopoverRequest };
let layerIds = 0;

/**
 * One anchored layer for the whole app (mounted once in the root layout), over the app dimmed
 * by the shared `Backdrop` (inputs and dropdowns dim; reordering blurs).
 */
export function PickerHost({ children }: PropsWithChildren) {
  const [layer, setLayer] = useState<Layer | null>(null);
  const [host] = useState(() => ({
    open: ((r) => setLayer({ id: ++layerIds, kind: 'list', request: r as unknown as PickerRequest })) as Open,
    popover: ((r) => setLayer({ id: ++layerIds, kind: 'popover', request: r })) as OpenPopover,
  }));
  // A layer opened while the previous one fades out must not be cleared by the old one's end.
  const gone = useCallback((l: Layer) => setLayer((cur) => (cur === l ? null : cur)), []);
  return (
    <PickerContext value={host}>
      {children}
      {layer?.kind === 'list' ? <ListLayer key={layer.id} request={layer.request} onGone={() => gone(layer)} /> : null}
      {layer?.kind === 'popover' ? <PopoverLayer key={layer.id} request={layer.request} onGone={() => gone(layer)} /> : null}
    </PickerContext>
  );
}

/**
 * Fade in on mount. `close` settles the outcome at once (the request's `onClose`, then `after`),
 * so the field under the layer already shows the new value while the layer fades out; then the
 * layer unmounts. Back closes too.
 */
function useLayerMotion(onClose: () => void, onGone: () => void) {
  const t = useTheme();
  const progress = useSharedValue(0);
  const closing = useRef(false);
  useEffect(() => {
    progress.value = withTiming(1, { duration: t.motion.base, easing: Easing.out(Easing.cubic) });
  }, [progress, t.motion.base]);
  const close = useCallback(
    (after?: () => void) => {
      if (closing.current) return;
      closing.current = true;
      onClose();
      after?.();
      progress.value = withTiming(0, { duration: t.motion.fast, easing: Easing.in(Easing.quad) }, (done) => {
        if (done) scheduleOnRN(onGone);
      });
    },
    [onClose, onGone, progress, t.motion.fast],
  );
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      close();
      return true;
    });
    return () => sub.remove();
  }, [close]);
  return { progress, close };
}

function PopoverLayer({ request, onGone }: { request: PopoverRequest; onGone: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  const { progress, close } = useLayerMotion(request.onClose, onGone);
  const { anchor, width, height, centerAt, field } = request;
  const top = Math.max(insets.top + t.space.md, Math.min(anchor.y + anchor.height / 2 - centerAt, win.height - insets.bottom - t.space.md - height));
  const left = Math.max(t.space.md, Math.min(field ? anchor.x + anchor.width - width : anchor.x + anchor.width / 2 - width / 2, win.width - width - t.space.md));
  // Grows out of the field: starts the size of the anchor, centred on it.
  const panel = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ scaleY: anchor.height / height + (1 - anchor.height / height) * progress.value }],
  }));
  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      {/* Closes on touch-down, not release: what the panel shows at that instant is what's kept. */}
      <Backdrop progress={progress} dim onPress={() => close()} closeOnPressIn />
      <Animated.View
        style={[
          { position: 'absolute', left, top, width, height, transformOrigin: `50% ${centerAt}px`, ...panelLook(t) },
          panel,
        ]}
      >
        {request.render(close)}
      </Animated.View>
    </View>
  );
}

/** A row with a second line under its label. */
const TALL_ROW = 52;
/** About how wide a letter of an option is, and what stands beside its words (the tick, a mark). */
const LETTER_W = 9.5;
const TICK_W = 28;
const MARK_W = 32;

const MAX_VISIBLE_ROWS = 6;

function ListLayer({ request, onGone }: { request: PickerRequest; onGone: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  const [chosen, setChosen] = useState(request.selected);
  const motion = useLayerMotion(request.onClose, onGone);
  const progress = motion.progress;
  const close = (value?: string) => {
    if (value !== undefined) {
      setChosen(value); // highlight moves under the finger before the layer fades
      request.onSelect(value); // the field updates underneath while we fade out
    }
    motion.close();
  };

  const INSET = t.space.nest;
  const ROW = request.options.some((o) => o.sub) ? TALL_ROW : controlHeight(t);
  // Its words start where the field's do.
  const PAD = FIELD_PAD - INSET;
  // Geometry: open over the field, edge on edge; if the list would run off the bottom, slide it (and the label) up.
  // A long list shows half of the next row, so it reads as "scroll for more" before any scrollbar.
  const starts = (i: number) => !!request.options[i]?.group && request.options[i]!.group !== request.options[i - 1]?.group;
  // A part's name takes a row of its own, so every row is as tall as the others.
  const lines = request.options.length + request.options.filter((_, i) => starts(i)).length;
  const scrolls = lines > MAX_VISIBLE_ROWS;
  const rows = scrolls ? MAX_VISIBLE_ROWS + 0.5 : lines;
  const panelHeight = rows * ROW + INSET * 2;
  const bottomLimit = win.height - insets.bottom - t.space.md;
  const top = Math.max(insets.top + t.space.xl, Math.min(request.anchor.y, bottomLimit - panelHeight));
  const words = Math.max(...request.options.map((o) => (o.label.length + (o.detail ? o.detail.length + 1 : 0)) * LETTER_W + (o.mark ? MARK_W : 0)));
  const width = Math.min(win.width - 2 * t.space.md, Math.max(request.anchor.width, request.width ?? 0, words + TICK_W + 2 * FIELD_PAD));
  // A list wider than its field keeps the edge nearest the screen's: the field's right one on the right half, else its left.
  const onRight = request.anchor.x + request.anchor.width / 2 > win.width / 2;
  const left = Math.max(t.space.md, Math.min(onRight ? request.anchor.x + request.anchor.width - width : request.anchor.x, win.width - width - t.space.md));
  const selectedIndex = Math.max(0, request.options.findIndex((o) => o.value === request.selected));
  const selectedLine = selectedIndex + request.options.slice(0, selectedIndex + 1).filter((_, i) => starts(i)).length;
  const initialOffset = Math.max(0, Math.min((selectedLine - 2) * ROW, (lines - rows) * ROW));

  const panel = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * -8 }, { scaleY: 0.94 + 0.06 * progress.value }],
  }));

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Backdrop progress={progress} dim onPress={() => close()}>
        {request.labelRect ? <FieldName request={request} rect={request.labelRect} listTop={top} listLeft={left} /> : null}
      </Backdrop>

      <Animated.View
        accessibilityLabel={request.label}
        style={[
          {
            position: 'absolute',
            left,
            top,
            width,
            height: panelHeight,
            transformOrigin: 'top',
            ...panelLook(t),
          },
          panel,
        ]}
      >
        <ScrollView contentContainerStyle={{ padding: INSET }} contentOffset={{ x: 0, y: initialOffset }} showsVerticalScrollIndicator={scrolls} persistentScrollbar={scrolls}>
          {request.options.map((o, i) => {
            const selected = o.value === chosen;
            return (
              <Fragment key={o.value}>
              {starts(i) ? (
                <View style={{ height: ROW, justifyContent: 'flex-end', paddingBottom: t.space.xs, paddingHorizontal: PAD }}>
                  <Label accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX}>{o.group}</Label>
                </View>
              ) : null}
              <Pressable
                onPress={() => close(o.value)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                style={({ pressed }) => ({
                  height: ROW,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: t.space.sm,
                  paddingHorizontal: PAD,
                  ...(selected || pressed ? chosenLook(t) : null),
                })}
              >
                {o.mark ? <SetMark mark={o.mark.text} color={o.mark.color} size={24} /> : null}
                <View style={{ flex: 1 }}>
                  <Body
                    weight={selected ? '700' : '500'}
                    tone={(request.tone as Record<string, 'danger'> | undefined)?.[o.value] ?? 'ink'}
                    style={{ fontSize: t.type.bar }}
                    numberOfLines={1}
                    maxFontSizeMultiplier={o.sub ? TWO_LINE_TEXT_MAX : FIXED_TEXT_MAX}
                  >
                    {o.label}
                  </Body>
                  {o.sub ? <Label numberOfLines={1} maxFontSizeMultiplier={TWO_LINE_TEXT_MAX}>{o.sub}</Label> : null}
                </View>
                {o.detail ? <Label numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX} tone={selected ? 'accent' : 'muted'}>{o.detail}</Label> : null}
                <View style={{ width: 20 }}>{selected ? <Glyph name="check" size={18} color={t.colors.accent} /> : null}</View>
              </Pressable>
              </Fragment>
            );
          })}
        </ScrollView>
      </Animated.View>
    </View>
  );
}

/** The field's own name, redrawn over the dimmed app: gone where a wide list lies over it. Moved up with the list, it covers what it lands on. */
function FieldName({ request, rect, listTop, listLeft }: { request: PickerRequest; rect: Rect; listTop: number; listLeft: number }) {
  const t = useTheme();
  const top = listTop - (request.anchor.y - rect.y);
  if (request.beside && listLeft < rect.x + rect.width) return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: rect.x, top, width: Math.ceil(rect.width) + 1, borderRadius: t.radius.sm, backgroundColor: top === rect.y ? 'transparent' : t.colors.canvas }}>
      {request.beside ? <Body tone="accent">{request.label}</Body> : <Label tone="accent">{request.label}</Label>}
    </View>
  );
}
