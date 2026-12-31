import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type PropsWithChildren, type ReactNode } from 'react';
import { BackHandler, StyleSheet, View, useWindowDimensions } from 'react-native';
import { BlurTargetView } from 'expo-blur';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { showPill } from '../pill/pill';
import { useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../Button';
import { glow } from '../energy';
import { fieldClearance, sheetRoom, useKeyboardLift } from '../keyboard/covered';
import { Body, Display } from '../Text';
import { Backdrop, type BlurTarget } from '../backdrop/Backdrop';
import { GrabBar, useSheetMotion } from '../sheet/sheetMotion';

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'accent' | 'danger';
}

/** `close` animates the sheet away, then runs `after` (navigate, save…). */
export type SheetRender = (close: (after?: () => void) => void) => ReactNode;

export interface SheetOptions {
  dismissable?: boolean;
  /** For a long list: the sheet stands at a drawer's full height whatever it shows, and its content fills it and scrolls by itself. */
  fills?: boolean;
}

interface Dialog {
  /** Yes/no question as a bottom sheet over the blurred screen. Resolves false on dismiss. */
  confirm: (o: ConfirmOptions) => Promise<boolean>;
  /**
   * Any content in the same sheet (end-workout summary, forms). It renders at the app root, so
   * only theme/safe-area context is available: pass stores and data in as props.
   */
  sheet: (render: SheetRender, opts?: SheetOptions) => void;
}

const DialogContext = createContext<Dialog | null>(null);
export function useDialog(): Dialog {
  const d = use(DialogContext);
  if (!d) throw new Error('DialogHost is missing at the root');
  return d;
}

interface Request {
  id: number;
  render: SheetRender;
  dismissable: boolean;
  fills?: boolean;
  onDismiss?: () => void;
}

/**
 * One sheet layer for the app (mounted once in the root layout), like the picker layer. Every sheet
 * moves like a drawer (ui/sheet/sheetMotion): drag the grab bar down or tap outside to close.
 */
export function DialogHost({ children }: PropsWithChildren) {
  const target = useRef<ComponentRef<typeof View>>(null);
  const [request, setRequest] = useState<Request | null>(null);
  const seq = useRef(0);

  const dialog = useMemo<Dialog>(
    () => ({
      sheet: (render, opts) => setRequest({ id: ++seq.current, render, dismissable: opts?.dismissable ?? true, fills: opts?.fills }),
      confirm: (o) =>
        new Promise<boolean>((resolve) => {
          setRequest({
            id: ++seq.current,
            dismissable: true,
            onDismiss: () => resolve(false),
            render: (close) => <ConfirmBody o={o} onAnswer={(yes) => close(() => resolve(yes))} />,
          });
        }),
    }),
    [],
  );

  const gone = useCallback(() => {
    setRequest(null);
    showPill();
  }, []);
  return (
    <DialogContext value={dialog}>
      <BlurTargetView ref={target} style={{ flex: 1 }}>
        {children}
      </BlurTargetView>
      {request ? <SheetLayer key={request.id} request={request} blurTarget={target} onGone={gone} /> : null}
    </DialogContext>
  );
}

function ConfirmBody({ o, onAnswer }: { o: ConfirmOptions; onAnswer: (yes: boolean) => void }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.md }}>
      <Display size={24} tone={o.tone === 'danger' ? 'danger' : 'ink'}>{o.title}</Display>
      {o.message ? <Body tone="muted">{o.message}</Body> : null}
      <View style={{ flexDirection: 'row', gap: t.space.sm, marginTop: t.space.sm }}>
        <GhostButton label={o.cancelLabel ?? 'Keep'} onPress={() => onAnswer(false)} style={{ flex: 1 }} />
        <GhostButton label={o.confirmLabel} tone={o.tone ?? 'accent'} solid onPress={() => onAnswer(true)} style={{ flex: 1 }} />
      </View>
    </View>
  );
}

function SheetLayer({ request, blurTarget, onGone }: { request: Request; blurTarget: BlurTarget; onGone: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const dismissed = useRef(false);
  const gone = useCallback(() => {
    onGone();
    if (dismissed.current) request.onDismiss?.();
  }, [onGone, request]);
  const m = useSheetMotion({ dismissable: request.dismissable, onClosed: gone });
  const { close } = m;
  const dismiss = useCallback(() => {
    if (!request.dismissable) return;
    dismissed.current = true;
    close();
  }, [close, request.dismissable]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      dismiss();
      return true;
    });
    return () => sub.remove();
  }, [dismiss]);

  // The keyboard adds its height under the content (less the safe-area padding, which it covers), so the
  // sheet grows up with it, frame by frame, until it fills the window; from there the content scrolls.
  const { height: screenH } = useWindowDimensions();
  const top = insets.top + t.space.md;
  const lift = useKeyboardLift();
  const [height, setHeight] = useState(0);
  const panel = useAnimatedStyle(() => ({ transform: [{ translateY: m.off.value }] }));
  // One that fills grows with the keyboard too, as far as there is room, and its content ends above it.
  const full = request.fills ? Math.min(screenH * t.size.drawer.xl, screenH - top) : 0;
  const tall = useAnimatedStyle(() => (full ? { height: Math.min(screenH - top, full + Math.max(0, lift.value - insets.bottom)) } : {}), [full, screenH, top, insets.bottom]);
  const clear = useAnimatedStyle(() => ({ paddingBottom: Math.max(0, lift.value - insets.bottom) }), [insets.bottom]);

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Backdrop progress={m.shown} dim blurTarget={blurTarget} onPress={dismiss} />
      <Animated.View
        pointerEvents={m.gone ? 'none' : 'auto'}
        onLayout={(e) => {
          m.onLayout(e);
          // Its own height, without a keyboard: what is left above it is how far it can rise.
          if (lift.value === 0) setHeight(e.nativeEvent.layout.height);
        }}
        style={[
          {
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            maxHeight: screenH - top,
            backgroundColor: t.colors.surface,
            borderTopWidth: 3,
            borderColor: t.colors.accent,
            borderTopLeftRadius: t.radius.lg,
            borderTopRightRadius: t.radius.lg,
            ...glow(t, 'lg'),
            paddingBottom: insets.bottom + t.space.lg,
          },
          tall,
          panel,
        ]}
      >
        <GestureDetector gesture={m.drag}>
          <View style={{ paddingBottom: t.space.sm }}>
            <GrabBar />
          </View>
        </GestureDetector>
        {request.fills ? (
          <Animated.View style={[{ flex: 1, paddingHorizontal: t.space.lg }, clear]}>{request.render((after) => close(after))}</Animated.View>
        ) : (
        <KeyboardAwareScrollView
          mode="layout"
          style={{ flexGrow: 0, flexShrink: 1 }}
          // Its padding is inside it, so an outline or a shadow at the side is not cut off.
          contentContainerStyle={{ paddingHorizontal: t.space.lg }}
          extraKeyboardSpace={-insets.bottom}
          bottomOffset={fieldClearance({ air: t.space.lg, rises: sheetRoom(screenH, top, height) })}
          keyboardShouldPersistTaps="handled"
        >
          {request.render((after) => close(after))}
        </KeyboardAwareScrollView>
        )}
      </Animated.View>
    </View>
  );
}
