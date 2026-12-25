import type { ComponentProps, ReactNode } from 'react';
import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Glyph, useTheme, type Theme } from '../theme/ThemeProvider';
import { LiveMark } from './AgentEdit';
import type { BlurTarget } from './backdrop/Backdrop';
import { edgeFade, usePressed } from './energy';
import { Glass } from './Glass';
import { InfoButton } from './InfoButton';

/** Height of the header's glass with its title on one line. */
export const HEADER_H = 48;

/** How much of a page's top its floating header covers: the page's content starts below it. */
export const headerRoom = (t: Theme, top: number, glass = HEADER_H) => top + t.space.sm + glass;

export interface HeaderProps {
  title: string;
  /** The stored field the title shows: it lights up when an agent changes it (ui/AgentEdit). */
  mark?: ComponentProps<typeof LiveMark>['field'];
  /** What the screen is for, behind an ⓘ. */
  about?: string;
  /** The page's own action, at the end of the glass. */
  action?: ReactNode;
  /** A page with nothing before it (a tab): no way back. */
  root?: boolean;
}

/**
 * Top of a page: one piece of floating glass, as wide as the page's content, that holds the way back, the page's
 * name and what it can do. The page scrolls under it, and fades out towards the status bar. Drawn by `Screen`
 * when it is given a `title`.
 */
export function FloatingHeader({ title, mark, about, action, root, over, height, onHeight }: HeaderProps & { over: BlurTarget; height: number; onHeight: (glass: number) => void }) {
  const t = useTheme();
  const { top } = useSafeAreaInsets();
  const press = usePressed(t, {});
  const room = headerRoom(t, top, height);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const words = (
    <Text accessibilityRole="header" style={{ flexShrink: 1, fontFamily: t.fonts.body, fontWeight: '700', fontSize: t.type.bar, lineHeight: 22, color: t.colors.ink }}>
      {title}
    </Text>
  );
  const name = mark ? <LiveMark field={mark} style={{ flexShrink: 1 }}>{words}</LiveMark> : words;
  const row = { flex: 1, minHeight: HEADER_H, flexDirection: 'row', alignItems: 'center', gap: t.space.sm } as const;
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0 }}>
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: room, ...edgeFade(t, 'top') }} />
      <Animated.View onLayout={(e) => onHeight(Math.round(e.nativeEvent.layout.height))} style={[{ marginTop: top + t.space.sm, marginHorizontal: t.space.md }, press.style]}>
        <Glass over={over} style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: root ? 20 : 14, paddingRight: about || action ? t.space.nest : 20 }}>
          {root ? (
            <View style={row}>{name}</View>
          ) : (
            <Pressable accessibilityRole="button" accessibilityLabel={`Back, ${title}`} onPress={back} {...press.handlers} style={[row, { opacity: press.pressed ? t.effects.focusDim : 1 }]}>
              <Glyph name="chevron.back" size={20} color={t.colors.ink} />
              {name}
            </Pressable>
          )}
          {about ? <InfoButton title={title} about={[{ text: about }]} /> : null}
          {action}
        </Glass>
      </Animated.View>
    </View>
  );
}
