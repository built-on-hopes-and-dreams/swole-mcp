import { useRef, useState, type ComponentRef, type PropsWithChildren, type ReactNode } from 'react';
import { RefreshControl, View } from 'react-native';
import { BlurTargetView } from 'expo-blur';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { withAlpha } from '@swole/shared';
import { useTheme } from '../theme/ThemeProvider';
import { FloatingHeader, headerRoom, type HeaderProps } from './FloatingHeader';
import { KeypadScrollView } from './keypad/KeypadScrollView';
import { fieldClearance, useKeyboardLift } from './keyboard/covered';
import { pageEdge } from './page';
import { PageGlow } from './PageGlow';
import { useOverlayInset } from './overlayInset';

/**
 * Standard screen: canvas background, safe areas, keyboard-aware scroll, and an optional footer
 * pinned under the content (primary action). Top inset sits on the container so nothing scrolls
 * under the status bar. Scroll content and the footer clear anything floating at the bottom (the
 * In progress workout bar, ui/overlayInset); a non-scrolling screen's own list does that itself.
 * The footer floats: the page runs on behind it, darkening toward the bottom edge, and pads its end by the
 * footer's height, so its last row scrolls clear. A non-scrolling page's own list ends above it.
 *
 * With a `title` the page has a floating glass header (ui/FloatingHeader): it scrolls under the header and the
 * status bar, and starts below them.
 *
 * It lies on the soft lights every page has (ui/PageGlow).
 *
 * Keyboard (ui/keyboard/covered): the footer rides on top of it, and the focused field scrolls clear of
 * both. A non-scrolling screen's content ends at the footer, so its own list shrinks. `refresh` adds pull-down refresh for server data.
 */
export function Screen({ children, title, mark, about, action, root, footer, scroll = true, refresh }: PropsWithChildren<Partial<HeaderProps> & { footer?: ReactNode; scroll?: boolean; refresh?: () => Promise<unknown> }>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const overlay = useOverlayInset();
  const pad = { paddingHorizontal: pageEdge(t) };
  const page = useRef<ComponentRef<typeof View>>(null);
  const covered = title ? headerRoom(t, insets.top) : 0;
  const [refreshing, setRefreshing] = useState(false);
  const pull = refresh
    ? () => {
        setRefreshing(true);
        void refresh().finally(() => setRefreshing(false));
      }
    : undefined;
  // The footer's bottom padding clears the navigation bar; on the keyboard it needs only a little air.
  const rest = Math.max(insets.bottom + t.space.md, overlay);
  const hidden = footer ? rest - t.space.md : 0;
  const lift = useKeyboardLift(hidden);
  const [footerHeight, setFooterHeight] = useState(0);
  const riding = useAnimatedStyle(() => ({ transform: [{ translateY: -lift.value }] }));
  const shrinking = useAnimatedStyle(() => ({ paddingBottom: lift.value }));
  const content = scroll ? (
    <KeypadScrollView
      covered={covered}
      bottomOffset={fieldClearance({ air: t.space.lg, footer: footer ? footerHeight - hidden : 0 })}
      keyboardShouldPersistTaps="handled"
      refreshControl={pull ? <RefreshControl refreshing={refreshing} progressViewOffset={covered} onRefresh={pull} tintColor={t.colors.inkMuted} colors={[t.colors.accent]} progressBackgroundColor={t.colors.surface} /> : undefined}
      contentContainerStyle={{ flexGrow: 1, paddingTop: title ? covered + t.space.lg : t.space.md, paddingBottom: t.space.lg + (footer ? footerHeight : Math.max(overlay, insets.bottom)), ...pad }}
    >
      {children}
    </KeypadScrollView>
  ) : (
    <View style={{ flex: 1, paddingTop: title ? covered + t.space.lg : t.space.md, ...pad }}>{children}</View>
  );
  return (
    <Animated.View style={[{ flex: 1, backgroundColor: t.colors.canvas, paddingTop: title ? 0 : insets.top }, scroll ? null : shrinking]}>
      {title ? (
        <>
          <BlurTargetView ref={page} style={{ flex: 1, backgroundColor: t.colors.canvas }}>
            <PageGlow />
            {content}
          </BlurTargetView>
          <FloatingHeader title={title} mark={mark} about={about} action={action} root={root} over={page} />
        </>
      ) : (
        <>
          <PageGlow />
          {content}
        </>
      )}
      {footer ? (
        <Animated.View
          pointerEvents="box-none"
          onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)}
          style={[
            {
              ...pad,
              paddingTop: t.space.lg,
              paddingBottom: rest,
            },
            scroll ? { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundImage: `linear-gradient(180deg, ${withAlpha(t.colors.canvas, 0)}, ${withAlpha(t.colors.canvas, t.effects.footerShade)})` } : null,
            scroll ? riding : null,
          ]}
        >
          {footer}
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}
