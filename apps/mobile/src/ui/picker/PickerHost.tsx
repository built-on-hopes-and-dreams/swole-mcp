import { createContext, use, useCallback, useEffect, useRef, useState, type ComponentRef, type PropsWithChildren, type ReactNode, type RefObject } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { BlurTargetView, BlurView } from 'expo-blur';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { Body, Label } from '../Text';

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
}

export interface PickerRequest<V extends string = string> {
  /** Field label, re-drawn sharp above the blur at its on-screen position. */
  label: string;
  labelRect: Rect;
  /** The field's value box: the list opens exactly over it. */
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
 * Anything else anchored on a field (duration wheels, …): the same layer (blur, tap outside to
 * close, back, fade) around a panel the caller draws. `centerAt` is the y inside the panel that
 * lands on the anchor's vertical centre, so a wheel's selected row sits exactly where the value was.
 */
export interface PopoverRequest {
  anchor: Rect;
  width: number;
  height: number;
  centerAt: number;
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
 * One anchored layer for the whole app (mounted once in the root layout). Everything else renders
 * inside a BlurTargetView so the layer can blur it on Android too
 * (https://docs.expo.dev/versions/latest/sdk/blur-view/ — BlurTargetView + blurMethod).
 */
export function PickerHost({ children }: PropsWithChildren) {
  const target = useRef<ComponentRef<typeof View>>(null);
  const [layer, setLayer] = useState<Layer | null>(null);
  const [host] = useState(() => ({
    open: ((r) => setLayer({ id: ++layerIds, kind: 'list', request: r as unknown as PickerRequest })) as Open,
    popover: ((r) => setLayer({ id: ++layerIds, kind: 'popover', request: r })) as OpenPopover,
  }));
  // A layer opened while the previous one fades out must not be cleared by the old one's end.
  const gone = useCallback((l: Layer) => setLayer((cur) => (cur === l ? null : cur)), []);
  return (
    <PickerContext value={host}>
      <BlurTargetView ref={target} style={{ flex: 1 }}>
        {children}
      </BlurTargetView>
      {layer?.kind === 'list' ? <ListLayer key={layer.id} request={layer.request} blurTarget={target} onGone={() => gone(layer)} /> : null}
      {layer?.kind === 'popover' ? <PopoverLayer key={layer.id} request={layer.request} blurTarget={target} onGone={() => gone(layer)} /> : null}
    </PickerContext>
  );
}

type BlurTarget = RefObject<ComponentRef<typeof View> | null>;

/**
 * Fade in on mount. `close` settles the outcome at once (the request's `onClose`, then `after`),
 * so the field under the blur already shows the new value while the layer fades out; then the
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

/** Blur + scrim over the app; a tap on it closes the layer. */
function Backdrop({ progress, blurTarget, onPress, children }: { progress: SharedValue<number>; blurTarget: BlurTarget; onPress: () => void; children?: ReactNode }) {
  const t = useTheme();
  const style = useAnimatedStyle(() => ({ opacity: progress.value }));
  return (
    <Animated.View style={[StyleSheet.absoluteFill, style]}>
      <BlurView blurTarget={blurTarget} blurMethod="dimezisBlurViewSdk31Plus" intensity={45} tint="dark" style={StyleSheet.absoluteFill} />
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.scrim }]} onPress={onPress} accessibilityLabel="Close" />
      {children}
    </Animated.View>
  );
}

function PopoverLayer({ request, blurTarget, onGone }: { request: PopoverRequest; blurTarget: BlurTarget; onGone: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  const { progress, close } = useLayerMotion(request.onClose, onGone);
  const { anchor, width, height, centerAt } = request;
  const top = Math.max(insets.top + t.space.md, Math.min(anchor.y + anchor.height / 2 - centerAt, win.height - insets.bottom - t.space.md - height));
  const left = Math.max(t.space.md, Math.min(anchor.x + anchor.width / 2 - width / 2, win.width - width - t.space.md));
  // Grows out of the field: starts the size of the anchor, centred on it.
  const panel = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ scaleY: anchor.height / height + (1 - anchor.height / height) * progress.value }],
  }));
  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Backdrop progress={progress} blurTarget={blurTarget} onPress={() => close()} />
      <Animated.View
        style={[
          { position: 'absolute', left, top, width, height, transformOrigin: `50% ${centerAt}px`, backgroundColor: t.colors.surface, borderRadius: t.radius.sm, borderWidth: 1.5, borderColor: t.colors.accent, overflow: 'hidden' },
          panel,
        ]}
      >
        {request.render(close)}
      </Animated.View>
    </View>
  );
}

const ROW = 52;
const MAX_VISIBLE_ROWS = 6;

function ListLayer({ request, blurTarget, onGone }: { request: PickerRequest; blurTarget: BlurTarget; onGone: () => void }) {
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

  // Geometry: open over the field; if the list would run off the bottom, slide it (and the label) up.
  const rows = Math.min(request.options.length, MAX_VISIBLE_ROWS);
  const panelHeight = rows * ROW + 3;
  const bottomLimit = win.height - insets.bottom - t.space.md;
  const top = Math.max(insets.top + t.space.xl, Math.min(request.anchor.y, bottomLimit - panelHeight));
  const labelTop = top - (request.anchor.y - request.labelRect.y);
  const width = Math.max(request.anchor.width, request.width ?? 0);
  const left = Math.max(t.space.md, Math.min(request.anchor.x, win.width - width - t.space.md));
  const selectedIndex = Math.max(0, request.options.findIndex((o) => o.value === request.selected));
  const initialOffset = Math.max(0, Math.min(selectedIndex * ROW - ROW * 2, request.options.length * ROW - rows * ROW));

  const panel = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * -8 }, { scaleY: 0.94 + 0.06 * progress.value }],
  }));

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Backdrop progress={progress} blurTarget={blurTarget} onPress={() => close()}>
        <View pointerEvents="none" style={{ position: 'absolute', left: request.labelRect.x, top: labelTop }}>
          <Label tone="accent">{request.label}</Label>
        </View>
      </Backdrop>

      <Animated.View
        style={[
          {
            position: 'absolute',
            left,
            top,
            width,
            height: panelHeight,
            backgroundColor: t.colors.surface,
            borderWidth: 1.5,
            borderColor: t.colors.accent,
            borderRadius: t.radius.sm,
            transformOrigin: 'top',
            overflow: 'hidden',
          },
          panel,
        ]}
      >
        <ScrollView contentOffset={{ x: 0, y: initialOffset }} showsVerticalScrollIndicator={request.options.length > rows}>
          {request.options.map((o) => {
            const selected = o.value === chosen;
            return (
              <Pressable
                key={o.value}
                onPress={() => close(o.value)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                style={({ pressed }) => ({
                  height: ROW,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: t.space.sm,
                  paddingRight: t.space.md,
                  backgroundColor: pressed ? t.colors.line : selected ? t.colors.canvas : 'transparent',
                })}
              >
                <View style={{ width: 3, alignSelf: 'stretch', backgroundColor: selected ? t.colors.accent : 'transparent' }} />
                <Body
                  weight={selected ? '700' : '400'}
                  tone={(request.tone as Record<string, 'danger'> | undefined)?.[o.value] ?? 'ink'}
                  style={{ flex: 1, fontSize: 18, marginLeft: t.space.sm }}
                  numberOfLines={1}
                >
                  {o.label}
                </Body>
                {o.detail ? <Label tone={selected ? 'accent' : 'muted'}>{o.detail}</Label> : null}
                <View style={{ width: 20 }}>{selected ? <Glyph name="check" size={18} color={t.colors.accent} /> : null}</View>
              </Pressable>
            );
          })}
        </ScrollView>
      </Animated.View>
    </View>
  );
}
