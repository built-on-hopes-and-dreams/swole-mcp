import { memo, useMemo, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image, type ImageSource } from 'expo-image';
import type { WorkoutMediaKind } from '@swole/shared';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { useStorageToken } from '../../lib/storage/phone';
import { useOnline } from '../../lib/useOnline';
import type { MediaItem } from './hooks';
import { localMedia, remoteMedia } from './service';

export type MediaSource = ImageSource & { uri: string };

/** Where to draw one from: this phone's own copy, else the private bucket with the reader's session (null until that is known). */
export function mediaSource(item: Pick<MediaItem, 'id' | 'owner'>, file: WorkoutMediaKind | 'thumb', token: string | null): MediaSource | null {
  // A video not made small yet plays from the one that was picked.
  const uri = localMedia(item.owner, item.id, file) ?? (file === 'video' ? localMedia(item.owner, item.id, 'original') : null);
  if (uri) return { uri };
  // Named by what it is, not by the session it was read with, so it is downloaded once.
  return token ? { uri: remoteMedia(item.owner, item.id, file), headers: { authorization: `Bearer ${token}` }, cacheKey: `workout-media/${item.id}/${file}` } : null;
}

/** A photo, or a video's picture, filling its place; the thumbnail stands there until the sharp one is in. */
export const MediaImage = memo(function MediaImage({ item, sharp = false, fit = 'cover', style }: { item: MediaItem; sharp?: boolean; fit?: 'cover' | 'contain'; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const token = useStorageToken();
  const online = useOnline();
  // Looked up again when it was uploaded, which moves the phone's copy (it is a new item then).
  const thumb = useMemo(() => mediaSource(item, 'thumb', token), [item, token]);
  const full = useMemo(() => (sharp && item.kind === 'photo' ? mediaSource(item, 'photo', token) : null), [item, sharp, token]);
  const source = full ?? thumb;
  // Not here and not reachable: offline, or still on the phone that took it. Tried again from elsewhere, or once there is a connection.
  const from = `${source?.uri} ${token} ${online} ${item.own?.state}`;
  const [failed, setFailed] = useState<string | null>(null);
  const missing = failed === from;
  return (
    <View style={[{ overflow: 'hidden' }, style]}>
      {missing ? (
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.raised }]}>
          <Glyph name={item.kind === 'video' ? 'play' : 'camera'} size={20} color={t.colors.inkMuted} />
        </View>
      ) : source ? (
        <Image onError={() => setFailed(from)} source={source} placeholder={source === thumb ? undefined : thumb} placeholderContentFit={fit} contentFit={fit} cachePolicy="disk" transition={0} style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors />
      ) : (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.raised }]} />
      )}
    </View>
  );
});
