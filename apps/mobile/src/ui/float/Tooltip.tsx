import { useCallback, useEffect, useId, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useTheme } from '../../theme/ThemeProvider';
import { Label } from '../Text';
import { useFloat, useFloatSize } from './FloatHost';

/** Widest a tooltip gets before its text wraps. */
const MAX_W = 240;

/**
 * A label shown above a control while it is held (ADR 0039): drawn on the top layer, so no row,
 * card or sheet clips it, centred over the control and kept inside the screen. Returns a ref for
 * the control and show / hide.
 */
export function useTooltip(text: string): { ref: RefObject<ComponentRef<typeof View> | null>; show: () => void; hide: () => void } {
  const float = useFloat();
  const id = useId();
  const ref = useRef<ComponentRef<typeof View>>(null);
  const show = useCallback(() => {
    ref.current?.measureInWindow((x, y, width) => float.set(id, <Tip text={text} centerX={x + width / 2} top={y} />));
  }, [float, id, text]);
  const hide = useCallback(() => float.set(id, null), [float, id]);
  // A control that goes away takes its tooltip with it.
  useEffect(() => hide, [hide]);
  return { ref, show, hide };
}

function Tip({ text, centerX, top }: { text: string; centerX: number; top: number }) {
  const t = useTheme();
  const layer = useFloatSize();
  // Measured once laid out (hidden until then), so it can centre on the control and still stay
  // inside the screen's margins. It is laid out in a row of the screen's whole width and moved from
  // there: placed by its left edge, a tip near the right edge would be measured in the room left there.
  const insets = useSafeAreaInsets();
  const [box, setBox] = useState({ w: 0, h: 0 });
  const w = box.w;
  const left = Math.max(t.space.sm, Math.min(centerX - w / 2, layer.width - w - t.space.sm));
  // Above the control, but never under the status bar: a control at the very top pushes it down only that far.
  const bottom = Math.min(layer.height - top + t.space.sm, layer.height - insets.top - t.space.xs - box.h);
  return (
    <Animated.View
      entering={FadeIn.duration(t.motion.fast)}
      exiting={FadeOut.duration(t.motion.fast)}
      pointerEvents="none"
      style={{ position: 'absolute', left: 0, right: 0, bottom, alignItems: 'flex-start' }}
    >
      <View
        onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
        style={{
          maxWidth: MAX_W,
          opacity: w ? 1 : 0,
          transform: [{ translateX: left }],
          paddingHorizontal: t.space.sm,
          paddingVertical: t.space.xs,
          borderRadius: t.radius.sm,
          backgroundColor: t.colors.ink,
        }}
      >
        <Label style={{ color: t.colors.canvas }}>{text}</Label>
      </View>
    </Animated.View>
  );
}
