import { Text, type TextProps, type TextStyle } from 'react-native';
import type { ThemeTokens } from '@swole/shared';
import { useTheme } from '../theme/ThemeProvider';

type Tone = 'ink' | 'muted' | 'accent' | 'danger' | 'onAccent' | 'success';

export type { Tone };
function useTone(tone: Tone) {
  const { colors } = useTheme();
  return { ink: colors.ink, muted: colors.inkMuted, accent: colors.accent, danger: colors.danger, onAccent: colors.onAccent, success: colors.success }[tone];
}

/** Line height of `Display` at a size: poster leading, or bold leading when it is in the body face (small sizes, `tabular`). */
export function displayLineHeight(t: ThemeTokens, size: number, bodyFace = false) {
  return Math.round(size * (size >= t.type.posterMin && !bodyFace ? t.type.posterLeading : t.type.boldLeading));
}

/**
 * Bold type for titles, hero numbers and action labels (ADR 0032). From the theme's posterMin up it is the
 * theme's display face, all caps with a little tracking: screen and sheet titles, big numbers.
 * Below that, and wherever `tabular` asks for figures that keep their width (a running timer, a
 * keypad), it is the body face in bold, as written.
 */
export function Display({ size = 32, tone = 'ink', tabular = false, style, ...p }: TextProps & { size?: number; tone?: Tone; tabular?: boolean }) {
  const t = useTheme();
  const color = useTone(tone);
  const poster = size >= t.type.posterMin && !tabular;
  const face: TextStyle = poster
    ? {
        fontFamily: t.fonts.display,
        fontWeight: '900',
        textTransform: 'uppercase',
        letterSpacing: size * t.type.posterTracking,
        lineHeight: displayLineHeight(t, size),
      }
    : { fontFamily: t.fonts.body, fontWeight: '700', lineHeight: displayLineHeight(t, size, true) };
  return <Text {...p} style={[face, { fontSize: size, color, includeFontPadding: false }, tabular ? { fontVariant: ['tabular-nums'] } : null, style]} />;
}

export function Body({ weight = '400', tone = 'ink', style, ...p }: TextProps & { weight?: '400' | '500' | '700'; tone?: Tone }) {
  const t = useTheme();
  const color = useTone(tone);
  return <Text {...p} style={[{ fontFamily: t.fonts.body, fontWeight: weight, fontSize: 16, lineHeight: 22, color }, style]} />;
}

/** Small quiet text: field and column names, metadata, section names. Normal case, so lists stay easy to read (ADR 0032). */
export function Label({ tone = 'muted', style, ...p }: TextProps & { tone?: Tone }) {
  const t = useTheme();
  const color = useTone(tone);
  return <Text {...p} style={[{ fontFamily: t.fonts.body, fontWeight: '500', fontSize: 13, lineHeight: 17, color }, style]} />;
}

/** The short line over a screen title ("Library", "Afternoon"): small bold caps in the accent (ADR 0032). */
export function Kicker({ tone = 'accent', style, ...p }: TextProps & { tone?: Tone }) {
  const t = useTheme();
  const color = useTone(tone);
  return (
    <Text
      {...p}
      style={[
        {
          fontFamily: t.fonts.body,
          fontWeight: '700',
          fontSize: t.type.kicker.size,
          lineHeight: Math.round(t.type.kicker.size * t.type.boldLeading),
          letterSpacing: t.type.kicker.tracking,
          textTransform: 'uppercase',
          color,
        },
        style,
      ]}
    />
  );
}

/** The label on compact buttons and slides: bold caps in the body face, one line (ADR 0032). */
export function Caps({ tone = 'ink', style, ...p }: TextProps & { tone?: Tone }) {
  const t = useTheme();
  const color = useTone(tone);
  return (
    <Text
      numberOfLines={1}
      {...p}
      style={[
        {
          fontFamily: t.fonts.body,
          fontWeight: '700',
          fontSize: t.type.caps.size,
          lineHeight: Math.round(t.type.caps.size * t.type.boldLeading),
          letterSpacing: t.type.caps.tracking,
          textTransform: 'uppercase',
          color,
        },
        style,
      ]}
    />
  );
}
