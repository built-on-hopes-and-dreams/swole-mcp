import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type PropsWithChildren, type ReactNode, type RefObject } from 'react';
import { BackHandler, Pressable, StyleSheet, View } from 'react-native';
import { BlurTargetView, BlurView } from 'expo-blur';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import { useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../Button';
import { Body, Display } from '../Text';

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'accent' | 'danger';
}

/** `close` animates the sheet away, then runs `after` (navigate, save…). */
export type SheetRender = (close: (after?: () => void) => void) => ReactNode;

interface Dialog {
  /** Yes/no question as a bottom sheet over the blurred screen. Resolves false on dismiss. */
  confirm: (o: ConfirmOptions) => Promise<boolean>;
  /**
   * Any content in the same sheet (end-workout summary, forms). It renders at the app root, so
   * only theme/safe-area context is available: pass stores and data in as props.
   */
  sheet: (render: SheetRender, opts?: { dismissable?: boolean }) => void;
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
  onDismiss?: () => void;
}

/** One sheet layer for the app (mounted once in the root layout), like the picker layer. */
export function DialogHost({ children }: PropsWithChildren) {
  const target = useRef<ComponentRef<typeof View>>(null);
  const [request, setRequest] = useState<Request | null>(null);
  const seq = useRef(0);

  const dialog = useMemo<Dialog>(
    () => ({
      sheet: (render, opts) => setRequest({ id: ++seq.current, render, dismissable: opts?.dismissable ?? true }),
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

  return (
    <DialogContext value={dialog}>
      <BlurTargetView ref={target} style={{ flex: 1 }}>
        {children}
      </BlurTargetView>
      {request ? <SheetLayer key={request.id} request={request} blurTarget={target} onGone={() => setRequest(null)} /> : null}
    </DialogContext>
  );
}

function ConfirmBody({ o, onAnswer }: { o: ConfirmOptions; onAnswer: (yes: boolean) => void }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.md }}>
      <Display size={40} tone={o.tone === 'danger' ? 'danger' : 'ink'}>{o.title}</Display>
      {o.message ? <Body tone="muted">{o.message}</Body> : null}
      <View style={{ flexDirection: 'row', gap: t.space.sm, marginTop: t.space.sm }}>
        <GhostButton label={o.cancelLabel ?? 'Keep'} onPress={() => onAnswer(false)} style={{ flex: 1 }} />
        <GhostButton label={o.confirmLabel} tone={o.tone ?? 'accent'} solid onPress={() => onAnswer(true)} style={{ flex: 1 }} />
      </View>
    </View>
  );
}

function SheetLayer({ request, blurTarget, onGone }: { request: Request; blurTarget: RefObject<ComponentRef<typeof View> | null>; onGone: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const progress = useSharedValue(0);
  const closing = useRef(false);

  useEffect(() => {
    progress.value = withTiming(1, { duration: t.motion.base, easing: Easing.out(Easing.cubic) });
  }, [progress, t.motion.base]);

  const close = useCallback(
    (after?: () => void, dismissed = false) => {
      if (closing.current) return;
      closing.current = true;
      const finish = () => {
        onGone();
        if (dismissed) request.onDismiss?.();
        after?.();
      };
      progress.value = withTiming(0, { duration: t.motion.fast, easing: Easing.in(Easing.quad) }, (done) => {
        if (done) scheduleOnRN(finish);
      });
    },
    [onGone, progress, request, t.motion.fast],
  );

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (request.dismissable) close(undefined, true);
      return true;
    });
    return () => sub.remove();
  }, [close, request.dismissable]);

  const backdrop = useAnimatedStyle(() => ({ opacity: progress.value }));
  // Ride up with the keyboard, frame by frame (react-native-keyboard-controller); the safe-area
  // padding is under the keyboard then, so don't lift by it twice.
  const kb = useReanimatedKeyboardAnimation();
  const panel = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.value) * 60 + kb.height.value + insets.bottom * kb.progress.value }],
    opacity: progress.value,
  }));

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Animated.View style={[StyleSheet.absoluteFill, backdrop]}>
        <BlurView blurTarget={blurTarget} blurMethod="dimezisBlurViewSdk31Plus" intensity={45} tint="dark" style={StyleSheet.absoluteFill} />
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.scrim }]}
          onPress={() => request.dismissable && close(undefined, true)}
          accessibilityLabel="Close"
        />
      </Animated.View>
      <Animated.View
        style={[
          {
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: t.colors.surface,
            borderTopWidth: 3,
            borderColor: t.colors.accent,
            paddingHorizontal: t.space.lg,
            paddingTop: t.space.lg,
            paddingBottom: insets.bottom + t.space.lg,
          },
          panel,
        ]}
      >
        {request.render((after) => close(after))}
      </Animated.View>
    </View>
  );
}
