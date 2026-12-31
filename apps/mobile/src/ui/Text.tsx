import { Text, type TextProps } from 'react-native';
import type { ThemeTokens } from '@swole/shared';
import { useTheme } from '../theme/ThemeProvider';

type Tone = 'ink' | 'muted' | 'accent' | 'danger' | 'onAccent' | 'success';

export type { Tone };
function useTone(tone: Tone) {
  const { colors } = useTheme();
  return { ink: colors.ink, muted: colors.inkMuted, accent: colors.accent, danger: colors.danger, onAccent: colors.onAccent, success: colors.success }[tone];
}

/** Line height of a `Figure` at a size. */
export function figureLineHeight(t: ThemeTokens, size: number) {
  return Math.round(size * t.type.figureLeading);
}

/** Bold type in the body face, as written: titles, names, a running clock (`tabular` keeps its figures the same width) (ADR 0074). */
export function Display({ size: px, tone = 'ink', tabular = false, style, ...p }: TextProps & { size?: number; tone?: Tone; tabular?: boolean }) {
  const t = useTheme();
  const size = px ?? t.type.title;
  const color = useTone(tone);
  return (
    <Text
      {...p}
      style={[
        { fontFamily: t.fonts.body, fontWeight: '700', fontSize: size, lineHeight: Math.round(size * t.type.boldLeading), color, includeFontPadding: false },
        tabular ? { fontVariant: ['tabular-nums'] } : null,
        style,
      ]}
    />
  );
}

/** A number the screen is about: sets done, a total, a record. Bold, in the app's one face, its digits all of one width (ADR 0115). */
export function Figure({ size, tone = 'ink', style, ...p }: TextProps & { size?: number; tone?: Tone }) {
  const t = useTheme();
  const color = useTone(tone);
  const px = size ?? t.type.stat;
  return (
    <Text
      {...p}
      style={[{ fontFamily: t.fonts.body, fontWeight: '700', fontVariant: ['tabular-nums'], fontSize: px, lineHeight: figureLineHeight(t, px), color, includeFontPadding: false }, style]}
    />
  );
}

export function Body({ weight = '400', tone = 'ink', style, ...p }: TextProps & { weight?: '400' | '500' | '700'; tone?: Tone }) {
  const t = useTheme();
  const color = useTone(tone);
  return <Text {...p} style={[{ fontFamily: t.fonts.body, fontWeight: weight, fontSize: t.type.body, lineHeight: 22, color }, style]} />;
}

/** Small quiet text: field and column names, metadata, section names. Normal case, so lists stay easy to read (ADR 0032). */
export function Label({ tone = 'muted', style, ...p }: TextProps & { tone?: Tone }) {
  const t = useTheme();
  const color = useTone(tone);
  return <Text {...p} style={[{ fontFamily: t.fonts.body, fontWeight: '500', fontSize: t.type.detail, lineHeight: 17, color }, style]} />;
}

/** A name over its box, never broken in two: smaller where the box is narrower than the word. */
export function NameOver(p: TextProps & { tone?: Tone }) {
  return <Label numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5} {...p} />;
}

/** A small bold line that says what the thing under or beside it is ("In progress", a card's date). */
export function Kicker({ tone = 'accent', style, ...p }: TextProps & { tone?: Tone }) {
  return <Label tone={tone} {...p} style={[{ fontWeight: '700' }, style]} />;
}

/** The label on every button and slide: bold, as written, one line. */
export function ButtonLabel({ tone = 'ink', style, ...p }: TextProps & { tone?: Tone }) {
  const t = useTheme();
  return <Display numberOfLines={1} size={t.type.button} tone={tone} {...p} style={style} />;
}
