import { memo, useCallback } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { FIXED_TEXT_MAX } from '../../ui/cellSize';
import { Skeleton } from '../../ui/Skeleton';
import { Label } from '../../ui/Text';
import { formatRestClock } from '../workout/format';
import { MediaImage } from './MediaImage';
import type { MediaItem } from './hooks';

/** Opens one full screen among the others it stands with. The user's own follow what changes; a friend's are as the post had them. */
export function openMedia(items: readonly MediaItem[], at: number) {
  const item = items[at]!;
  router.push({ pathname: '/workout/media', params: { at: item.id, items: JSON.stringify(items) } });
}

/** A picture's shape, kept between a tall phone picture and a wide one, so a strip stays a strip. */
const shape = (m: Pick<MediaItem, 'width' | 'height'>, tall: number, wide: number) => Math.min(wide, Math.max(tall, m.width / m.height));

/** A word or sign on a picture, on a backing of its own so it reads over anything. */
function Mark({ glyph, text, tone = 'ink' }: { glyph?: GlyphSlot; text?: string; tone?: 'ink' | 'danger' }) {
  const t = useTheme();
  const color = tone === 'danger' ? t.colors.danger : t.colors.ink;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, height: 20, minWidth: 20, justifyContent: 'center', paddingHorizontal: 5, borderRadius: 10, backgroundColor: t.colors.canvas }}>
      {glyph ? <Glyph name={glyph} size={11} color={color} /> : null}
      {text ? <Label tone="ink" maxFontSizeMultiplier={FIXED_TEXT_MAX} style={{ fontSize: t.type.tiny, lineHeight: 14, color, fontVariant: ['tabular-nums'] }}>{text}</Label> : null}
    </View>
  );
}

/** What one is, for a screen reader. */
export const mediaWords = (m: MediaItem, of?: string) =>
  [m.kind === 'video' ? `Video, ${Math.round(m.durationMs! / 1000)} seconds` : 'Photo', of, m.own?.audience === 'only_me' ? 'only you see it' : null, m.own?.state === 'failed' ? 'not uploaded' : null].filter(Boolean).join(', ');

export const MediaTile = memo(function MediaTile({ item: m, width, height, mark, sharp, at = 0, onOpen }: { item: MediaItem; width: number | '100%'; /** Left out: as its own shape asks. */ height?: number; /** The set it is of. */ mark?: string; sharp?: boolean; /** Its place among those it stands with. */ at?: number; /** Left out: only to look at. */ onOpen?: (at: number) => void }) {
  const t = useTheme();
  const size = height === undefined ? { width, aspectRatio: shape(m, 0.8, 1.78) } : { width, height };
  return (
    <Pressable onPress={onOpen && (() => onOpen(at))} disabled={!onOpen} accessibilityRole={onOpen ? 'imagebutton' : 'image'} accessibilityLabel={mediaWords(m, mark ? `set ${mark}` : undefined)} style={({ pressed }) => ({ ...size, opacity: pressed ? 0.7 : 1 })}>
      <MediaImage item={m} sharp={sharp} style={{ width: '100%', height: '100%', borderRadius: t.radius.md }} />
      <View pointerEvents="none" style={{ position: 'absolute', left: 6, right: 6, top: 6, flexDirection: 'row', justifyContent: 'space-between' }}>
        <View>{mark ? <Mark text={mark} /> : null}</View>
        {m.own?.audience === 'only_me' ? <Mark glyph="lock" /> : null}
      </View>
      <View pointerEvents="none" style={{ position: 'absolute', left: 6, right: 6, bottom: 6, flexDirection: 'row', justifyContent: 'space-between' }}>
        <View>{m.kind === 'video' ? <Mark glyph="play" text={formatRestClock(Math.max(1, Math.round(m.durationMs! / 1000)))} /> : null}</View>
        {m.own?.state === 'failed' ? <Mark glyph="info" tone="danger" /> : null}
      </View>
    </Pressable>
  );
});

/** Photos and videos side by side at one height, with a place for each still being added. Nothing at all when there are none. */
export const MediaStrip = memo(function MediaStrip({ items, adding = 0, height = 96, marks, bleed = 0, onOpen }: { items: readonly MediaItem[]; adding?: number; height?: number; /** The mark of a set, by its id. */ marks?: (setId: string) => string | undefined; /** How far it scrolls past the edge of what holds it. */ bleed?: number; /** Null: only to look at. */ onOpen?: ((at: number) => void) | null }) {
  const t = useTheme();
  // One and the same between renders, so a tick in the card above draws no picture again.
  const openOne = useCallback((at: number) => openMedia(items, at), [items]);
  const open = onOpen === null ? undefined : (onOpen ?? openOne);
  if (!items.length && !adding) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -bleed, flexGrow: 0 }} contentContainerStyle={{ gap: t.space.sm, paddingHorizontal: bleed }}>
      {items.map((m, i) => (
        <MediaTile key={m.id} item={m} height={height} width={Math.round(height * shape(m, 0.7, 1.4))} mark={m.setId ? marks?.(m.setId) : undefined} at={i} onOpen={open} />
      ))}
      {Array.from({ length: adding }, (_, i) => (
        <Skeleton key={i} width={Math.round(height * 0.75)} height={height} style={{ borderRadius: t.radius.md }} />
      ))}
    </ScrollView>
  );
});

/** What a post shows: one picture as wide as the post, several side by side. `still`: a preview, nothing to open. */
export function PostMedia({ items, still = false }: { items: readonly MediaItem[]; still?: boolean }) {
  const open = useCallback((at: number) => openMedia(items, at), [items]);
  if (!items.length) return null;
  if (items.length === 1) return <MediaTile item={items[0]!} width="100%" sharp onOpen={still ? undefined : open} />;
  return <MediaStrip items={items} height={208} onOpen={still ? null : undefined} />;
}
