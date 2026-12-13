import { ActivityIndicator, Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { Label } from './Text';

/** Square profile picture (the theme is hard-edged), or the theme's empty-avatar glyph. */
export function Avatar({ uri, size = 96 }: { uri: string | null; size?: number }) {
  const t = useTheme();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: t.radius.sm,
        borderWidth: 1,
        borderColor: t.colors.line,
        backgroundColor: t.colors.surface,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      {uri ? (
        <Image source={uri} style={{ width: size, height: size }} contentFit="cover" transition={150} cachePolicy="memory-disk" />
      ) : (
        <Glyph name="avatar.empty" size={size * 0.62} color={t.colors.inkMuted} />
      )}
    </View>
  );
}

/** Avatar with a camera badge; tapping asks the parent to pick a new picture. */
export function AvatarPicker({
  uri,
  busy,
  error,
  onPress,
  size = 96,
}: {
  uri: string | null;
  busy?: boolean;
  error?: string | null;
  onPress: () => void;
  size?: number;
}) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md }}>
      <Pressable onPress={onPress} disabled={busy} accessibilityRole="button" accessibilityLabel="Change profile picture">
        {({ pressed }) => (
          <View style={{ opacity: pressed ? 0.8 : 1 }}>
            <Avatar uri={uri} size={size} />
            <View
              style={{
                position: 'absolute',
                right: -6,
                bottom: -6,
                width: 30,
                height: 30,
                borderRadius: t.radius.sm,
                backgroundColor: t.colors.accent,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {busy ? <ActivityIndicator size="small" color={t.colors.onAccent} /> : <Glyph name="camera" size={18} color={t.colors.onAccent} />}
            </View>
          </View>
        )}
      </Pressable>
      <View style={{ flex: 1, gap: 4 }}>
        <Label tone={error ? 'danger' : 'muted'}>{error ?? (busy ? 'Uploading…' : uri ? 'Tap to change' : 'Add a photo · optional')}</Label>
      </View>
    </View>
  );
}
