import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { Body, Label } from './Text';

/** Round profile picture, or the theme's empty-avatar glyph. */
export function Avatar({ uri, size = 96 }: { uri: string | null; size?: number }) {
  const t = useTheme();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: t.radius.pill,
        backgroundColor: t.colors.raised,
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

/** Whose profile this is, under their picture. */
export function PersonName({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <Body accessibilityRole="header" weight="700" style={{ fontSize: t.type.title, lineHeight: Math.round(t.type.title * t.type.boldLeading), textAlign: 'center' }}>
      {children}
    </Body>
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
    <View style={{ alignItems: 'center', gap: t.space.sm }}>
      <Pressable onPress={onPress} disabled={busy} accessibilityRole="button" accessibilityLabel="Change profile picture">
        {({ pressed }) => (
          <View style={{ opacity: pressed ? 0.8 : 1 }}>
            <Avatar uri={uri} size={size} />
            <View
              style={{
                position: 'absolute',
                right: 0,
                bottom: 0,
                width: 30,
                height: 30,
                borderRadius: t.radius.pill,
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
      {/* The camera says the picture can be changed; words only while something is happening, or before there is one. */}
      {error || busy || !uri ? <Label tone={error ? 'danger' : 'muted'}>{error ?? (busy ? 'Uploading…' : 'Add a photo')}</Label> : null}
    </View>
  );
}
