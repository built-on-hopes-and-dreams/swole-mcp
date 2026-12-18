import type { PropsWithChildren, ReactNode } from 'react';
import { Pressable, ScrollView, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import { router } from 'expo-router';
import type { GlyphSlot } from '@swole/shared';
import { NestedSwipeView } from '../../../modules/nested-swipe';
import { tabBeside } from '../../navigation/tabs';
import { usePageTab } from '../../ui/TabSkeleton';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { AnimatedPressable, usePressed } from '../../ui/energy';
import { Body, Display, Label } from '../../ui/Text';

/**
 * One section of the Library (ADR 0040), laid out like a shop's shelf: a logo tile, the section's
 * name and count, See all, then its cards in a row that scrolls sideways under the page's edges.
 * `adding` sits between the header and the row (an agent creating a document right now).
 */
export function Shelf({
  glyph,
  title,
  count,
  onSeeAll,
  adding,
  children,
}: PropsWithChildren<{ glyph: GlyphSlot; title: string; count: string; onSeeAll: () => void; adding?: ReactNode }>) {
  const t = useTheme();
  const logo = t.type.kickerGlyph * 3;
  return (
    <View style={{ gap: t.space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md }}>
        <View
          style={{
            width: logo,
            height: logo,
            borderRadius: t.radius.sm,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: t.colors.accentSoft,
            borderWidth: t.effects.stroke,
            borderColor: t.colors.edge,
          }}
        >
          <Glyph name={glyph} size={t.type.kickerGlyph * 1.6} color={t.colors.accent} />
        </View>
        <View style={{ flex: 1 }}>
          <Display size={24} numberOfLines={1}>
            {title}
          </Display>
          <Label tone="muted" numberOfLines={1}>
            {count}
          </Label>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`See all ${title.toLowerCase()}`}
          hitSlop={12}
          onPress={onSeeAll}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: t.space.xs,
            paddingHorizontal: t.space.md,
            paddingVertical: t.space.sm,
            borderRadius: t.radius.pill,
            borderWidth: t.effects.stroke,
            borderColor: t.colors.edge,
            backgroundColor: pressed ? t.colors.raised : 'transparent',
          })}
        >
          <Label tone="accent">See all</Label>
          <Glyph name="arrow.forward" size={t.type.kickerGlyph} color={t.colors.accent} />
        </Pressable>
      </View>
      {adding}
      <ShelfRow>{children}</ShelfRow>
    </View>
  );
}

/**
 * The shelf's cards, in a row that scrolls sideways under the page's edges. It sits on a tab page,
 * which swipes sideways too: the row keeps a sideways drag, and one that starts at the row's end
 * moves to the tab that way (ADR 0045).
 */
function ShelfRow({ children }: PropsWithChildren) {
  const t = useTheme();
  const tab = usePageTab();
  return (
    <NestedSwipeView
      onEdgeSwipe={(e) => {
        const next = tabBeside(tab, e.nativeEvent.step);
        if (next) router.navigate(next.href);
      }}
      style={{ marginHorizontal: -t.space.lg, marginVertical: -t.space.sm }}
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        // Room above and below the cards for an agent's tag and glow, which sit just outside a card.
        style={{ flexGrow: 0 }}
        contentContainerStyle={{ gap: t.space.md, paddingHorizontal: t.space.lg, paddingVertical: t.space.sm, alignItems: 'stretch' }}
      >
        {children}
      </ScrollView>
    </NestedSwipeView>
  );
}

/** Card widths for a shelf: exercises show a little over two cards, plans a little over one. */
export function useShelfWidths() {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const inner = width - t.space.lg * 2;
  return { small: Math.round((inner - t.space.md) / 2.3), wide: Math.round((inner - t.space.md) / 1.25) };
}

/** A card on a shelf: framed, springs on press, opens what it shows. `accent` outlines it in the accent (an unsaved draft). */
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
          borderRadius: t.radius.md,
          borderWidth: t.effects.stroke,
          borderColor: accent ? t.colors.accent : t.colors.line,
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

/** The last card of a shelf that makes a new one: a dashed frame with a plus. */
export function NewTile({ width, label, line, onPress }: { width: number; label: string; line: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        width,
        borderRadius: t.radius.md,
        borderWidth: t.effects.stroke,
        borderStyle: 'dashed',
        borderColor: t.colors.edge,
        backgroundColor: pressed ? t.colors.raised : 'transparent',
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
          borderWidth: t.effects.stroke,
          borderColor: t.colors.accent,
        }}
      >
        <Glyph name="plus" size={t.type.kickerGlyph * 1.2} color={t.colors.accent} />
      </View>
      <Body style={{ fontWeight: '700' }}>{label}</Body>
      <Label tone="muted">{line}</Label>
    </Pressable>
  );
}
