import { memo, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image, type ImageSource } from 'expo-image';
import type { WorkoutMediaKind } from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { useStorageToken, type MediaItem } from './hooks';
import { localMedia, remoteMedia } from './service';

/** Where to draw one from: this phone's own copy, else the private bucket with the reader's session (null until that is known). */
export function useMediaSource(item: Pick<MediaItem, 'id' | 'owner'>, file: WorkoutMediaKind | 'thumb'): (ImageSource & { uri: string }) | null {
  const token = useStorageToken();
  // A video not made small yet plays from the one that was picked.
  const uri = localMedia(item.owner, item.id, file) ?? (file === 'video' ? localMedia(item.owner, item.id, 'original') : null);
  if (uri) return { uri };
  // Named by what it is, not by the session it was read with, so it is downloaded once.
  return token ? { uri: remoteMedia(item.owner, item.id, file), headers: { authorization: `Bearer ${token}` }, cacheKey: `workout-media/${item.id}/${file}` } : null;
}

/** A photo, or a video's picture, filling its place; the thumbnail stands there until the sharp one is in. */
export const MediaImage = memo(function MediaImage({ item, sharp = false, fit = 'cover', style }: { item: MediaItem; sharp?: boolean; fit?: 'cover' | 'contain'; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  // Not here and not reachable: offline, or still on the phone that took it.
  const [missing, setMissing] = useState(false);
  const thumb = useMediaSource(item, 'thumb');
  const full = useMediaSource(item, 'photo');
  const source = sharp && item.kind === 'photo' ? full : thumb;
  return (
    <View style={[{ overflow: 'hidden' }, style]}>
      {missing ? (
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.raised }]}>
          <Glyph name={item.kind === 'video' ? 'play' : 'camera'} size={20} color={t.colors.inkMuted} />
        </View>
      ) : source ? (
        <Image onError={() => setMissing(true)} source={source} placeholder={source === thumb ? undefined : thumb} placeholderContentFit={fit} contentFit={fit} cachePolicy="disk" transition={0} style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />
      ) : (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.raised }]} />
      )}
    </View>
  );
});
