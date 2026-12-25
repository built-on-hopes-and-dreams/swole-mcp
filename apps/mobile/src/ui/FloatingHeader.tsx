import { router } from 'expo-router';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { withAlpha } from '@swole/shared';
import { Glyph, useTheme, type Theme } from '../theme/ThemeProvider';
import type { BlurTarget } from './backdrop/Backdrop';
import { AnimatedPressable, usePressed } from './energy';
import { Glass } from './Glass';

/** Height of the header's one control. */
const BAR_H = 48;

/** How much of a page's top its floating header covers: the page's content starts below it. */
export const headerRoom = (t: Theme, top: number) => top + t.space.sm + BAR_H;

/**
 * Top of a pushed page: one piece of floating glass that holds the way back and the page's name. The page
 * scrolls under it, and fades out towards the status bar. Drawn by `Screen` when it is given a `title`.
 */
export function FloatingHeader({ title, over }: { title: string; over: BlurTarget }) {
  const t = useTheme();
  const { top } = useSafeAreaInsets();
  const press = usePressed(t, {});
  const room = headerRoom(t, top);
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0 }}>
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: room, backgroundImage: `linear-gradient(180deg, ${t.colors.canvas} ${Math.round((top / room) * 100)}%, ${withAlpha(t.colors.canvas, 0)})` }} />
      <AnimatedPressable
        accessibilityRole="button"
        accessibilityLabel={`Back, ${title}`}
        onPress={() => router.back()}
        {...press.handlers}
        style={[{ alignSelf: 'flex-start', maxWidth: '100%', marginTop: top + t.space.sm, paddingHorizontal: t.space.md }, press.style]}
      >
        <Glass over={over} style={{ minHeight: BAR_H, flexDirection: 'row', alignItems: 'center', gap: t.space.sm, paddingLeft: 14, paddingRight: 20, opacity: press.pressed ? t.effects.focusDim : 1 }}>
          <Glyph name="chevron.back" size={20} color={t.colors.ink} />
          <Text accessibilityRole="header" style={{ flexShrink: 1, fontFamily: t.fonts.body, fontWeight: '700', fontSize: t.type.bar, lineHeight: 22, color: t.colors.ink }}>
            {title}
          </Text>
        </Glass>
      </AnimatedPressable>
    </View>
  );
}
