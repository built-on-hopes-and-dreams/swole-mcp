import type { PropsWithChildren, ReactNode } from 'react';
import { Pressable, ScrollView, View, type StyleProp, type ViewStyle } from 'react-native';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { AnimatedPressable, usePressed } from '../../ui/energy';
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
      style={{ flexGrow: 0, marginHorizontal: -pageEdge(t), marginVertical: -t.space.sm }}
      // Room above and below the cards for an agent's tag and glow, which sit just outside a card.
      contentContainerStyle={{ gap: t.space.sm + t.space.xs, paddingHorizontal: pageEdge(t), paddingVertical: t.space.sm, alignItems: 'stretch' }}
    >
      {children}
    </ScrollView>
  );
}

/** Card widths for a shelf: exercises show a little over two cards, plans a little over one. */
export function useShelfWidths() {
  const t = useTheme();
  const inner = usePageWidth();
  return { small: Math.round((inner - t.space.md) / 2.3), wide: Math.round((inner - t.space.md) / 1.25) };
}

/** A card on a shelf: springs on press, opens what it shows. `accent` outlines it in the accent (an unsaved draft). */
export function Tile({
  width,
  onPress,
  accessibilityLabel,
  accent = false,
  style,
  children,
}: PropsWithChildren<{ width: number; onPress: () => void; accessibilityLabel: string; accent?: boolean; style?: StyleProp<ViewStyle> }>) {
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
          borderRadius: t.radius.lg,
          borderCurve: 'continuous',
          borderWidth: t.effects.stroke,
          borderColor: accent ? t.colors.accent : 'transparent',
          backgroundColor: press.pressed ? t.colors.raised : t.colors.surface,
          overflow: 'hidden',
        },
        style,
        press.style,
      ]}
    >
      {children}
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
        borderRadius: t.radius.lg,
        borderCurve: 'continuous',
        backgroundColor: pressed ? t.colors.raised : t.colors.surface,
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
