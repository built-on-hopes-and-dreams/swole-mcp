import { useRef, type ComponentRef, type ReactNode } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { Body, Label } from './Text';
import { TILE_GAP, tileLayout } from './tiles';
import { usePageWidth } from './page';

export interface TileItem {
  key: string;
  glyph: GlyphSlot;
  title: string;
  /** The tile's value under its title (a unit). A menu has none: the title is enough. */
  value?: string;
  /** Opens or changes something: the tile is filled and answers a press. Without it, it only informs. */
  onPress?: (tile: TileRects) => void;
  tone?: 'danger';
  /** It opens a list to choose from: a down arrow says so. */
  picks?: boolean;
}

/** Where a pressed tile is on the screen, for a list that opens over it. */
export interface TileRects {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Compact tiles, an icon and a title each (ADR 0073): a menu's destinations, or facts at a glance with a
 * value under the title. Columns follow the width and the phone's text size (tileLayout), so no tile is
 * cut. A tile that can be pressed stands out from the surface; one that only informs lies in it.
 */
export function TileGrid({ tiles, label }: { tiles: readonly TileItem[]; label?: string }) {
  const t = useTheme();
  const { fontScale } = useWindowDimensions();
  const pageWidth = usePageWidth();
  const { columns, stacked } = tileLayout(pageWidth, fontScale);
  const rows: TileItem[][] = [];
  for (let i = 0; i < tiles.length; i += columns) rows.push(tiles.slice(i, i + columns));
  return (
    <View accessibilityLabel={label} style={{ gap: TILE_GAP }}>
      {rows.map((row) => (
        <View key={row[0]!.key} style={{ flexDirection: 'row', gap: TILE_GAP }}>
          {row.map((x) => (
            <Tile key={x.key} tile={x} stacked={stacked} />
          ))}
          {/* The last row keeps the columns' width. */}
          {Array.from({ length: columns - row.length }, (_, i) => (
            <View key={i} style={{ flex: 1 }} />
          ))}
        </View>
      ))}
    </View>
  );
}

function Tile({ tile: { glyph, title, value, onPress, picks, tone }, stacked }: { tile: TileItem; stacked: boolean }) {
  const t = useTheme();
  const box = useRef<ComponentRef<typeof View>>(null);
  // The column is the box around a tile: padding on the column itself would make informing tiles wider.
  const frame = {
    flexGrow: 1,
    flexDirection: stacked ? 'column' : 'row',
    alignItems: stacked ? 'flex-start' : 'center',
    gap: t.space.sm,
    minHeight: 48,
    paddingHorizontal: 10,
    paddingVertical: t.space.sm,
    borderRadius: t.radius.md,
    borderWidth: t.effects.hairline,
  } as const;
  const inside: ReactNode = (
    <>
      <Glyph name={glyph} size={20} color={tone === 'danger' ? t.colors.danger : onPress ? t.colors.accent : t.colors.inkMuted} />
      <View style={stacked ? { alignSelf: 'stretch' } : { flex: 1, minWidth: 0 }}>
        {value === undefined ? <Body weight="700" tone={tone ?? 'ink'} style={{ fontSize: 15, lineHeight: 19 }}>{title}</Body> : <Label>{title}</Label>}
        {value === undefined ? null : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
            <Body weight="700" style={{ fontSize: 15, lineHeight: 19, flexShrink: 1 }}>{value}</Body>
            {picks ? <Glyph name="chevron.down" size={12} color={t.colors.accent} /> : null}
          </View>
        )}
      </View>
    </>
  );
  if (!onPress)
    return (
      <View style={{ flex: 1 }}>
        <View accessible accessibilityLabel={value ? `${title}: ${value}` : title} style={{ ...frame, borderColor: 'transparent', backgroundColor: t.colors.surface }}>
          {inside}
        </View>
      </View>
    );
  return (
    <View ref={box} collapsable={false} style={{ flex: 1 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={value ? `${title}: ${value}` : title}
        onPress={() => box.current?.measureInWindow((x, y, width, height) => onPress({ x, y, width, height }))}
        style={({ pressed }) => ({ ...frame, borderColor: pressed ? t.colors.accent : 'transparent', backgroundColor: pressed ? t.colors.accentSoft : t.colors.raised })}
      >
        {inside}
      </Pressable>
    </View>
  );
}
