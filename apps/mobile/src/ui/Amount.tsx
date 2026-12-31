import { Text, View, type TextProps } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Figure, Label, type Tone } from './Text';

/** An amount in figures and units ("5 h 10 min", "102.5 kg"): the figures in the display face, everything that is not one small and quiet beside them. */
export function Amount({ value, size, tone, ...p }: Omit<TextProps, 'children' | 'style'> & { value: string; size?: number; tone?: Tone }) {
  const t = useTheme();
  return (
    <Figure {...p} size={size ?? t.type.cardValue} tone={tone}>
      {value.split(/([\d.,]*\d)/).map((part, i) => (i % 2 || !part.trim() || part.includes('•') ? part : <Text key={i} style={{ fontFamily: t.fonts.body, fontWeight: '500', fontSize: t.type.detail, letterSpacing: 0, color: t.colors.inkMuted }}>{part}</Text>))}
    </Figure>
  );
}

/**
 * What a card is about in one amount, with what goes with it small beside it, or under it where there is no room: it wraps, so
 * nothing ever runs out of its card. `lead`: what the amount is only a bound of ("up to").
 */
export function CardAmount({ lead, value, detail }: { lead?: string; value: string; detail?: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: t.space.md, rowGap: t.space.xxs }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', flexShrink: 1, gap: t.space.xs }}>
        {lead ? <Label>{lead}</Label> : null}
        <Amount value={value} />
      </View>
      {detail ? <Label style={{ flexShrink: 1 }}>{detail}</Label> : null}
    </View>
  );
}
