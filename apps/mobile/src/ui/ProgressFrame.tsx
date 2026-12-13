import { useState, type ReactNode } from 'react';
import { View, type ViewStyle } from 'react-native';
import Animated, { useAnimatedProps, type SharedValue } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

const AnimatedPath = Animated.createAnimatedComponent(Path);

/**
 * A progress stroke that runs around its content's rounded-rect outline, clockwise from top
 * centre. Works for a pill button (radius < height / 2) and a circle (square, radius = size / 2).
 * `progress` 0 → 1 fills it. `trackColor` draws the empty outline. `base` (0/1) shows a full ring
 * in a lighter `color` under the progress, e.g. a finished lap.
 * Purely visual and driven on the UI thread: whoever owns the shared values animates them.
 */
export function ProgressFrame({
  progress,
  base,
  color,
  trackColor,
  radius,
  stroke = 2,
  gap = 3,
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
  style?: ViewStyle;
  children: ReactNode;
}) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const pad = gap + stroke;
  // Sized from the outer box (content + padding), so the ring's outer edge is exactly the
  // frame's own size, also when the parent fixes the height.
  const geo = size ? outline(size.w, size.h, radius + pad, stroke) : null;
  const len = geo?.length ?? 0;
  const front = useAnimatedProps(() => ({ strokeDashoffset: len * (1 - Math.min(1, Math.max(0, progress.value))) }));
  const back = useAnimatedProps(() => ({ strokeOpacity: base ? base.value * 0.35 : 0 }));
  return (
    <View style={[{ padding: pad }, style]} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      {geo && size ? (
        <Svg width={size.w} height={size.h} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none">
          {trackColor ? <Path d={geo.d} stroke={trackColor} strokeWidth={stroke} fill="none" /> : null}
          <AnimatedPath d={geo.d} stroke={color} strokeWidth={stroke} fill="none" animatedProps={back} />
          <AnimatedPath d={geo.d} stroke={color} strokeWidth={stroke} fill="none" strokeDasharray={len} strokeLinecap="round" animatedProps={front} />
        </Svg>
      ) : null}
      {children}
    </View>
  );
}

/** Rounded rect path (centre of the stroke), starting at top centre, clockwise, and its length. */
function outline(W: number, H: number, R: number, stroke: number) {
  const s = stroke / 2;
  const w = W - stroke;
  const h = H - stroke;
  const r = Math.min(R - s, w / 2, h / 2);
  const x0 = s;
  const y0 = s;
  const cx = x0 + w / 2;
  const d = [
    `M ${cx} ${y0}`,
    `H ${x0 + w - r}`,
    `A ${r} ${r} 0 0 1 ${x0 + w} ${y0 + r}`,
    `V ${y0 + h - r}`,
    `A ${r} ${r} 0 0 1 ${x0 + w - r} ${y0 + h}`,
    `H ${x0 + r}`,
    `A ${r} ${r} 0 0 1 ${x0} ${y0 + h - r}`,
    `V ${y0 + r}`,
    `A ${r} ${r} 0 0 1 ${x0 + r} ${y0}`,
    `H ${cx}`,
  ].join(' ');
  return { d, length: 2 * (w - 2 * r) + 2 * (h - 2 * r) + 2 * Math.PI * r };
}
