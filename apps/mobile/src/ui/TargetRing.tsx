import type { ReactNode } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import { useTheme } from '../theme/ThemeProvider';

/**
 * A ring that fills toward a target, clockwise from the top, in the accent gradient (ADR 0032), with
 * whatever the screen puts in its middle. Past the target it stays full and a second lap runs on in
 * the soft accent: "above target", never an alarm (lifestyle X-6: no red, no failure). No target:
 * the empty track. `share` is value ÷ target.
 */
export function TargetRing({ share, size, stroke: width, children, accessibilityLabel }: { share: number | null; size: number; /** The band's width, where the ring is small. */ stroke?: number; children?: ReactNode; accessibilityLabel: string }) {
  const t = useTheme();
  const stroke = width ?? t.space.sm;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const first = share == null ? 0 : Math.min(1, Math.max(0, share));
  const over = share == null ? 0 : Math.min(1, Math.max(0, share - 1));
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={accessibilityLabel} style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Defs>
          <LinearGradient id="ring" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={t.colors.accent} />
            <Stop offset="1" stopColor={t.colors.accentEnd} />
          </LinearGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={t.colors.raised} strokeWidth={stroke} fill="none" />
        {first > 0 ? <Circle cx={size / 2} cy={size / 2} r={r} stroke="url(#ring)" strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${c * first} ${c}`} /> : null}
        {over > 0 ? <Circle cx={size / 2} cy={size / 2} r={r} stroke={t.colors.accentSoft} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${c * over} ${c}`} /> : null}
      </Svg>
      {children}
    </View>
  );
}
