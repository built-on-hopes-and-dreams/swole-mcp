import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { auraLook, cardLook } from './energy';
import { tuck } from './nest';
import { Display, Label } from './Text';

/**
 * A card's frame (the lifestyle cards, plan and stack cards): the raised surface and
 * its padding, its parts `gap` apart. With `onPress` the whole card is one button that lifts to
 * `raised` while pressed; `label` names it for screen readers (left out, they read what is in it), `hint` says what it opens.
 */
export function Card({ gap = 'sm', onPress, label, hint, aura, children }: { gap?: 'sm' | 'md'; onPress?: () => void; label?: string; hint?: string; /** The theme's colours washed over it: one card of a page at most (ui/energy). */ aura?: boolean; children: ReactNode }) {
  const t = useTheme();
  const frame = { gap: t.space[gap], padding: t.space.md };
  if (!onPress) return <View style={{ ...frame, ...cardLook(t), ...(aura ? auraLook(t) : null) }}>{children}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} onPress={onPress} style={({ pressed }) => ({ ...frame, ...cardLook(t, pressed) })}>
      {children}
    </Pressable>
  );
}

/** Buttons at a card's foot, tucked into its corners (ui/nest). */
export function CardActions({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <View style={{ flexDirection: 'row', gap: t.space.nest, marginHorizontal: tuck(t), marginBottom: tuck(t), marginTop: t.space.xs }}>{children}</View>;
}

/** A card's own name, with something about it at the end (a trend, its one or two small actions as chips). `note`: a word on it beside the name (the kind of day). */
export function CardTitle({ title, note, aside }: { title: string; note?: string; aside?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: t.space.sm }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: t.space.sm, flexShrink: 1 }}>
        <Display accessibilityRole="header" size={t.type.heading}>
          {title}
        </Display>
        {note ? <Label>{note}</Label> : null}
      </View>
      {typeof aside === 'string' ? <Label style={{ flexShrink: 1, textAlign: 'right' }}>{aside}</Label> : aside}
    </View>
  );
}
