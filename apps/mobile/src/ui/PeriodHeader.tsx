import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { IconButton } from './IconButton';
import { Body } from './Text';
import { TextButton } from './TextButton';

interface Step {
  /** What it does, for a screen reader ("Day before"). */
  label: string;
  /** Nothing further that way: it stays in place, faded. */
  disabled?: boolean;
  onPress: () => void;
}

/**
 * The name of the day or month on show, with the arrows that step through them together at the end. Nothing in it
 * ever moves: `home` ("Today") keeps its place before the arrows while there is nothing to go home from, and a long
 * name gets smaller before it gets a second line. With `onTitle` the name opens something to pick from.
 */
export function PeriodHeader({ title, onTitle, titleHint, home, back, next, extra }: { title: string; onTitle?: () => void; titleHint?: string; home?: { label: string; shown: boolean; onPress: () => void }; back: Step; next: Step; /** Before the arrows (what waits to sync). */ extra?: ReactNode }) {
  const t = useTheme();
  const name = (
    <Body accessibilityRole={onTitle ? undefined : 'header'} weight="700" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={{ fontSize: t.type.section, lineHeight: Math.round(t.type.section * t.type.boldLeading) }}>
      {title}
    </Body>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md }}>
      {onTitle ? (
        <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityHint={titleHint} onPress={onTitle} hitSlop={8} style={({ pressed }) => ({ flex: 1, opacity: pressed ? t.effects.focusDim : 1 })}>
          {name}
        </Pressable>
      ) : (
        <View style={{ flex: 1 }}>{name}</View>
      )}
      {extra}
      {home ? (
        <View style={{ opacity: home.shown ? 1 : 0 }} pointerEvents={home.shown ? 'auto' : 'none'} importantForAccessibility={home.shown ? 'auto' : 'no-hide-descendants'} accessibilityElementsHidden={!home.shown}>
          <TextButton label={home.label} onPress={home.onPress} />
        </View>
      ) : null}
      <IconButton glyph="chevron.back" accessibilityLabel={back.label} disabled={back.disabled} onPress={back.onPress} />
      <IconButton glyph="chevron.forward" accessibilityLabel={next.label} disabled={next.disabled} onPress={next.onPress} />
    </View>
  );
}
