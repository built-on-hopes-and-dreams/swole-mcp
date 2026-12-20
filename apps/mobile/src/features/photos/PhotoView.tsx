import { memo } from 'react';
import { Image, View, type ImageStyle, type ViewStyle } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { Skeleton } from '../../ui/Skeleton';
import { Label } from '../../ui/Text';
import { useOpenedPhoto, type Opened } from './hooks';

/** What a photo that can't show says: sealed with a key this phone doesn't hold, or not reachable now. */
export function photoProblem(o: Opened): string | null {
  return o.kind === 'locked' ? 'Sealed with a key this phone doesn’t have: enter your recovery phrase.' : o.kind === 'missing' ? 'Not on this phone and not reachable now.' : null;
}

/** One progress photo drawn from memory (opened by its key), its skeleton while it opens, or why it can't. */
export const PhotoView = memo(function PhotoView({ photo, width, height, style }: { photo: { id: string; keyId: string }; width: number; height: number; style?: ViewStyle }) {
  const t = useTheme();
  const o = useOpenedPhoto(photo);
  if (o.kind === 'loading') return <Skeleton width={width} height={height} style={style} />;
  if (o.kind !== 'ok')
    return (
      <View style={[{ width, height, alignItems: 'center', justifyContent: 'center', padding: t.space.sm, backgroundColor: t.colors.raised, borderRadius: t.radius.sm }, style]}>
        <Label style={{ textAlign: 'center' }}>{photoProblem(o)}</Label>
      </View>
    );
  return <Image source={{ uri: o.uri }} style={[{ width, height, borderRadius: t.radius.sm }, style as ImageStyle]} resizeMode="cover" accessibilityIgnoresInvertColors />;
});
