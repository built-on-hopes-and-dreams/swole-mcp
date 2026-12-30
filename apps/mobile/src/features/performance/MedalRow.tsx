import { Pressable, View } from 'react-native';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { Medal } from '../../ui/Medal';
import { Body, Label } from '../../ui/Text';
import { medalWords } from './present';

/** One medal of a list: the medal, what it is for and a line about it. With `onPress` it opens that. */
export function MedalRow({ rank, title, detail, arrow, hint, onPress }: {  rank: 1 | 2 | 3; title: string; detail: string; /** It leads somewhere of its own: its value stands out, with an arrow. */ arrow?: boolean; hint?: string; onPress?: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      disabled={!onPress}
      onPress={onPress}
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityLabel={`${medalWords(rank)}: ${title}, ${detail}`}
      accessibilityHint={hint}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: t.space.md, minHeight: 48, borderRadius: t.radius.sm, backgroundColor: pressed ? t.colors.raised : 'transparent' })}
    >
      <Medal rank={rank} size={arrow ? 20 : 22} />
      <View style={{ flex: 1 }}>
        <Body weight={arrow ? '700' : '500'} numberOfLines={1} style={{ fontVariant: ['tabular-nums'] }}>{title}</Body>
        <Label numberOfLines={arrow ? 1 : 2} style={{ fontVariant: ['tabular-nums'] }}>{detail}</Label>
      </View>
      {arrow ? <Glyph name="arrow.forward" size={14} color={t.colors.inkMuted} /> : null}
    </Pressable>
  );
}
