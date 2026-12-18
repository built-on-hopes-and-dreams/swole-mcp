import type { ReactNode } from 'react';
import { PixelRatio, View, type ViewStyle } from 'react-native';
import Animated, { useAnimatedProps, useAnimatedStyle, useDerivedValue, useSharedValue, type DerivedValue, type SharedValue } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

const AnimatedPath = Animated.createAnimatedComponent(Path);

/**
 * Dash pattern longer than any outline: the progress dash is drawn by moving the offset alone, so
 * the pattern never changes while the outline grows or shrinks.
 */
const DASH = 100_000;

/**
 * A progress stroke that runs around its content's rounded-rect outline, clockwise from top
 * centre. Works for a pill button (radius < height / 2) and a circle (square, radius = size / 2).
 * `progress` 0 → 1 fills it. `trackColor` draws the empty outline. `base` (0/1) shows a full ring
 * in a lighter `color` under the progress, e.g. a finished lap.
 *
 * Purely visual and driven on the UI thread: the outline is worked out in a worklet from the
 * frame's size, so it never waits for a React render. Pass `width` when the owner animates the
 * frame's width: the frame takes that width and the ring follows it in the same frame, so box and
 * ring move as one (ADR 0037).
 */
export function ProgressFrame({
  progress,
  base,
  color,
  trackColor,
  radius,
  stroke = 2,
  gap = 3,
  width,
  style,
  children,
}: {
  progress: SharedValue<number>;
  base?: SharedValue<number>;
  color: string;
  trackColor?: string;
  radius: number;
  stroke?: number;
  /** Space between the content and the ring. */
  gap?: number;
  /** The frame's outer width, ring included, driven by the owner on the UI thread. 0 = not known yet. */
  width?: DerivedValue<number> | SharedValue<number>;
  style?: ViewStyle;
  children: ReactNode;
}) {
  const laidW = useSharedValue(0);
  const laidH = useSharedValue(0);
  const pad = gap + stroke;
  // Sized from the outer box (content + padding), so the ring's outer edge is exactly the frame's
  // own size, also when the parent fixes the height.
  const geo = useDerivedValue(() => {
    const w = width && width.value > 0 ? width.value : laidW.value;
    const h = laidH.value;
    return w > 0 && h > 0 ? outline(w, h, radius + pad, stroke) : null;
  });
  const sized = useAnimatedStyle(() => (width && width.value > 0 ? { width: width.value } : {}));
  const track = useAnimatedProps(() => ({ d: geo.value?.d ?? 'M 0 0', strokeOpacity: geo.value ? 1 : 0 }));
  const back = useAnimatedProps(() => ({ d: geo.value?.d ?? 'M 0 0', strokeOpacity: geo.value && base ? base.value * 0.35 : 0 }));
  // The outline and the dash are separate updates: progress moves every frame, the outline only
  // when the frame's size does, so the path isn't sent to native on every tick.
  const shape = useAnimatedProps(() => ({ d: geo.value?.d ?? 'M 0 0' }));
  // The dash moves in whole device pixels: a timer's ring advances a few pixels a second, so most
  // frames change nothing visible, and an unchanged value is not sent to native (an SVG prop goes
  // through a full commit of the view tree, never the fast path). A long countdown then updates a
  // few times a second instead of every frame.
  const dp = PixelRatio.get();
  const dash = useAnimatedProps(() => {
    const p = Math.min(1, Math.max(0, progress.value));
    const g = geo.value;
    const filled = Math.round(p * (g?.length ?? 0) * dp) / dp;
    // Nothing filled draws nothing: a zero-length dash would still show its round cap as a dot.
    return { strokeDashoffset: DASH - filled, strokeOpacity: g && filled > 0 ? 1 : 0 };
  });
  return (
    <Animated.View
      style={[{ padding: pad }, style, sized]}
      onLayout={(e) => {
        // With an owner-driven width the frame's own width is that value; only the height is needed.
        if (!width) laidW.value = e.nativeEvent.layout.width;
        if (laidH.value !== e.nativeEvent.layout.height) laidH.value = e.nativeEvent.layout.height;
      }}
    >
      <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }} pointerEvents="none">
        <Svg width="100%" height="100%">
          {trackColor ? <AnimatedPath stroke={trackColor} strokeWidth={stroke} fill="none" animatedProps={track} /> : null}
          <AnimatedPath stroke={color} strokeWidth={stroke} fill="none" animatedProps={back} />
          <AnimatedPath stroke={color} strokeWidth={stroke} fill="none" strokeDasharray={[DASH, DASH]} strokeLinecap="round" animatedProps={[shape, dash]} />
        </Svg>
      </View>
      {children}
    </Animated.View>
  );
}

/** Rounded rect path (centre of the stroke), starting at top centre, clockwise, and its length. */
function outline(W: number, H: number, R: number, stroke: number) {
  'worklet';
  const s = stroke / 2;
  const w = W - stroke;
  const h = H - stroke;
  const r = Math.min(R - s, w / 2, h / 2);
  const x0 = s;
  const y0 = s;
  const cx = x0 + w / 2;
  const d =
    `M ${cx} ${y0} H ${x0 + w - r} A ${r} ${r} 0 0 1 ${x0 + w} ${y0 + r} V ${y0 + h - r} ` +
    `A ${r} ${r} 0 0 1 ${x0 + w - r} ${y0 + h} H ${x0 + r} A ${r} ${r} 0 0 1 ${x0} ${y0 + h - r} ` +
    `V ${y0 + r} A ${r} ${r} 0 0 1 ${x0 + r} ${y0} H ${cx}`;
  return { d, length: 2 * (w - 2 * r) + 2 * (h - 2 * r) + 2 * Math.PI * r };
}
