import type { PropsWithChildren, ReactNode } from 'react';
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { AnimatedPressable, usePressed, cardLook } from '../../ui/energy';
import { pageEdge, usePageWidth } from '../../ui/page';
import { SectionTitle } from '../../ui/SectionTitle';
import { Body, Label } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';

/**
 * One section of the Library (ADR 0040), laid out like a shop's shelf: the section's name
 * and count, See all, then its cards in a row that scrolls sideways under the page's edges.
 * `adding` sits between the header and the row (an agent creating a document right now).
 */
export function Shelf({
  title,
  count,
  onSeeAll,
  adding,
  children,
}: PropsWithChildren<{ title: string; count: string; onSeeAll: () => void; adding?: ReactNode }>) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.md }}>
      <SectionTitle title={title} detail={count} action={<TextButton label="See all" accessibilityLabel={`See all ${title.toLowerCase()}`} onPress={onSeeAll} />} />
      {adding}
      <ShelfRow>{children}</ShelfRow>
    </View>
  );
}

/**
 * The shelf's cards, in a row that scrolls sideways under the page's edges. A plain scroll view inside
 * the page's: Android gives a drag to whichever it moves along, so an up or down drag that starts on a
 * card scrolls the page (ADR 0064).
 */
function ShelfRow({ children }: PropsWithChildren) {
  const t = useTheme();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      decelerationRate="fast"
      style={{ flexGrow: 0, marginHorizontal: -pageEdge(t), marginTop: -t.space.md, marginBottom: -t.space.xl }}
      // Room above and below the cards for their shadows, and for an agent's tag and glow just outside a card.
      contentContainerStyle={{ gap: t.space.sm + t.space.xs, paddingHorizontal: pageEdge(t), paddingTop: t.space.md, paddingBottom: t.space.xl, alignItems: 'stretch' }}
    >
      {children}
    </ScrollView>
  );
}

/** Card widths for a shelf: exercises show almost two cards (their names need the width), plans a little over one. */
export function useShelfWidths() {
  const t = useTheme();
  const inner = usePageWidth();
  const { fontScale } = useWindowDimensions();
  // Wider with large text, so a name keeps its words.
  return { small: Math.round((inner - t.space.md) / Math.max(1.25, 1.9 / Math.max(1, fontScale))), wide: Math.round((inner - t.space.md) / 1.25) };
}

/**
 * A card on a shelf: springs on press, opens what it shows. Its width is set on the row it lies in, on
 * the card and on what is in it: in a row that scrolls sideways, words measured without a width count as one line, and the card came out too short.
 */
export function Tile({
  width,
  onPress,
  accessibilityLabel,
  children,
}: PropsWithChildren<{ width: number; onPress: () => void; accessibilityLabel: string }>) {
  const t = useTheme();
  const press = usePressed(t, {});
  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      {...press.handlers}
      style={[
        {
          width,
          flexGrow: 1,
          overflow: 'hidden',
          ...cardLook(t, press.pressed),
        },
        press.style,
      ]}
    >
      <View style={{ width, flexGrow: 1, padding: t.space.md, gap: t.space.sm }}>{children}</View>
    </AnimatedPressable>
  );
}

/** The last card of a shelf that makes a new one: a quiet card with a plus. */
export function NewTile({ width, label, line, onPress }: { width: number; label: string; line: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        width,
        ...cardLook(t, pressed),
        padding: t.space.md,
        justifyContent: 'center',
        gap: t.space.sm,
      })}
    >
      <View
        style={{
          width: t.type.kickerGlyph * 2.5,
          height: t.type.kickerGlyph * 2.5,
          borderRadius: t.radius.pill,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: t.colors.accentSoft,
        }}
      >
        <Glyph name="plus" size={t.type.kickerGlyph * 1.2} color={t.colors.accent} />
      </View>
      <Body weight="700">{label}</Body>
      <Label tone="muted">{line}</Label>
    </Pressable>
  );
}
