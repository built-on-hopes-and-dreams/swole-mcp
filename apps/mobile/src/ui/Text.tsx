import { Text, type TextProps } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

type Tone = 'ink' | 'muted' | 'accent' | 'danger' | 'onAccent' | 'success';

export type { Tone };
function useTone(tone: Tone) {
  const { colors } = useTheme();
  return { ink: colors.ink, muted: colors.inkMuted, accent: colors.accent, danger: colors.danger, onAccent: colors.onAccent, success: colors.success }[tone];
}

/** Condensed poster type. Uppercase by design. */
export function Display({ size = 64, tone = 'ink', style, ...p }: TextProps & { size?: number; tone?: Tone }) {
  const t = useTheme();
  const color = useTone(tone);
  return (
    <Text
      {...p}
      style={[{ fontFamily: t.fonts.display, fontSize: size, lineHeight: size * 0.86, color, textTransform: 'uppercase', includeFontPadding: false }, style]}
    />
  );
}

export function Body({ weight = '400', tone = 'ink', style, ...p }: TextProps & { weight?: '400' | '500' | '700'; tone?: Tone }) {
  const t = useTheme();
  const color = useTone(tone);
  return <Text {...p} style={[{ fontFamily: t.fonts.body, fontWeight: weight, fontSize: 16, lineHeight: 22, color }, style]} />;
}

/** Small monospaced labels: section markers, metadata, numbers. */
export function Label({ tone = 'muted', style, ...p }: TextProps & { tone?: Tone }) {
  const t = useTheme();
  const color = useTone(tone);
  return <Text {...p} style={[{ fontFamily: t.fonts.mono, fontSize: 11, letterSpacing: 1.4, textTransform: 'uppercase', color }, style]} />;
}
