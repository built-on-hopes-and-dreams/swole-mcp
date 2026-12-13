import { Text, type TextProps } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

type Tone = 'ink' | 'muted' | 'accent' | 'danger' | 'onAccent' | 'success';

export type { Tone };
function useTone(tone: Tone) {
  const { colors } = useTheme();
  return { ink: colors.ink, muted: colors.inkMuted, accent: colors.accent, danger: colors.danger, onAccent: colors.onAccent, success: colors.success }[tone];
}

/** Large bold type for titles and hero numbers (ADR 0017): the theme's display face, sentence case. */
export function Display({ size = 32, tone = 'ink', style, ...p }: TextProps & { size?: number; tone?: Tone }) {
  const t = useTheme();
  const color = useTone(tone);
  return (
    <Text
      {...p}
      style={[{ fontFamily: t.fonts.display, fontWeight: '700', fontSize: size, lineHeight: Math.round(size * 1.18), letterSpacing: size >= 24 ? -0.3 : 0, color, includeFontPadding: false }, style]}
    />
  );
}

export function Body({ weight = '400', tone = 'ink', style, ...p }: TextProps & { weight?: '400' | '500' | '700'; tone?: Tone }) {
  const t = useTheme();
  const color = useTone(tone);
  return <Text {...p} style={[{ fontFamily: t.fonts.body, fontWeight: weight, fontSize: 16, lineHeight: 22, color }, style]} />;
}

/** Small quiet text: field and column names, metadata, section names. Normal case (ADR 0017). */
export function Label({ tone = 'muted', style, ...p }: TextProps & { tone?: Tone }) {
  const t = useTheme();
  const color = useTone(tone);
  return <Text {...p} style={[{ fontFamily: t.fonts.body, fontWeight: '500', fontSize: 13, lineHeight: 17, color }, style]} />;
}
