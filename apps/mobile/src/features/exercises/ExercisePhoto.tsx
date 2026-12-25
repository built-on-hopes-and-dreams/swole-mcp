import { Image } from 'expo-image';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { env } from '../../lib/env';
import { Glyph, useTheme } from '../../theme/ThemeProvider';
import { exerciseImageUrl } from './images';

/**
 * An exercise's catalogue photo inside a card's padding, its corners sharing the center of the card's (ADR 0074).
 * While it loads, offline, or for an exercise with no photo, a plate with the exercise mark stands in its place.
 */
export function ExercisePhoto({ imagePath, style, children }: { imagePath: string | null; style: StyleProp<ViewStyle>; children?: ReactNode }) {
  const t = useTheme();
  const url = exerciseImageUrl(imagePath, env.supabaseUrl);
  return (
    <View style={[{ borderRadius: t.radius.md, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: t.colors.raised, alignItems: 'center', justifyContent: 'center' }, style]}>
      <Glyph name="dumbbell" size={t.type.heading * 1.5} color={t.colors.inkMuted} />
      {url ? <Image source={url} cachePolicy="memory-disk" contentFit="cover" transition={t.motion.base} style={StyleSheet.absoluteFill} /> : null}
      {children}
    </View>
  );
}
