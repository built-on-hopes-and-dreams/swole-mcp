import { use, useRef, useState, type ComponentRef, type PropsWithChildren, type ReactNode } from 'react';
import { RefreshControl, View } from 'react-native';
import { BlurTargetView } from 'expo-blur';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { dockLook, edgeFade } from './energy';
import { Ground } from './Ground';
import { FloatingHeader, HEADER_H, headerRoom, type HeaderProps } from './FloatingHeader';
import { PageFoot } from './PageFoot';
import { KeypadScrollView } from './keypad/KeypadScrollView';
import { fieldClearance, useKeyboardLift } from './keyboard/covered';
import { pageEdge } from './page';
import { TabPage, TabScrollView } from './pill/TabScrollView';
import { DockRoom, OverlayInsetProvider, useOverlayInset } from './overlayInset';

/**
 * Standard screen: canvas background, safe areas, keyboard-aware scroll, and an optional footer
 * pinned under the content (primary action). The page scrolls on behind the status bar, fading toward the
 * top edge so the clock stays readable. Scroll content and the footer clear anything floating at the bottom (the
 * In progress workout bar, ui/overlayInset); a non-scrolling screen's own list does that itself, with `useOverlayInset` inside the screen (ui/PageList).
 * The footer floats: the page runs on behind it, fading toward the bottom edge, and pads its end by the
 * footer's height, so its last row scrolls clear. A footer is buttons alone, each solid. Words, or anything else the page
 * would show through, go in a `dock` instead: a solid panel along the bottom edge that hides what scrolls under it.
 *
 * With a `title` the page has a floating glass header (ui/FloatingHeader): it scrolls under the header and the
 * status bar, and starts below them.
 *
 * Keyboard (ui/keyboard/covered): the footer rides on top of it, and the focused field scrolls clear of
 * both. A non-scrolling screen's content ends at the keyboard, so its own list shrinks. `refresh` adds pull-down refresh for server data.
 */
export function Screen({ children, title, mark, about, action, root, footer, dock, scroll = true, refresh }: PropsWithChildren<Partial<HeaderProps> & { footer?: ReactNode; dock?: ReactNode; scroll?: boolean; refresh?: () => Promise<unknown> }>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const overlay = useOverlayInset();
  const pad = { paddingHorizontal: pageEdge(t) };
  const page = useRef<ComponentRef<typeof View>>(null);
  // The glass is as tall as its title needs.
  const [glass, setGlass] = useState(HEADER_H);
  const covered = title ? headerRoom(t, insets.top, glass) : insets.top;
  const [refreshing, setRefreshing] = useState(false);
  const pull = refresh
    ? () => {
        setRefreshing(true);
        void refresh().finally(() => setRefreshing(false));
      }
    : undefined;
  const foot = dock ?? footer;
  // The footer's bottom padding clears the navigation bar; on the keyboard it needs only a little air.
  const rest = Math.max(insets.bottom + t.space.md, overlay);
  const hidden = foot ? rest - t.space.md : 0;
  const lift = useKeyboardLift(hidden);
  const [footerHeight, setFooterHeight] = useState(0);
  // What the page's end keeps free, a gap more: a footer has that gap in it already, where the page fades out over its buttons.
  const below = foot ? Math.max(0, footerHeight - (dock ? 0 : t.space.lg)) : Math.max(overlay, insets.bottom);
  const riding = useAnimatedStyle(() => ({ transform: [{ translateY: -lift.value }] }));
  const shrinking = useAnimatedStyle(() => ({ paddingBottom: lift.value }));
  const ofTab = use(TabPage) !== null;
  const content = scroll ? (
    <KeypadScrollView
      {...(ofTab ? { ScrollViewComponent: TabScrollView as never } : null)}
      covered={covered}
      bottomOffset={fieldClearance({ air: t.space.lg, footer: foot ? footerHeight - hidden : 0 })}
      keyboardShouldPersistTaps="handled"
      refreshControl={pull ? <RefreshControl refreshing={refreshing} progressViewOffset={covered} onRefresh={pull} tintColor={t.colors.inkMuted} colors={[t.colors.accent]} progressBackgroundColor={t.colors.surface} /> : undefined}
      contentContainerStyle={{ flexGrow: 1, paddingTop: covered + (title ? t.space.lg : t.space.md), paddingBottom: t.space.lg + below, ...pad }}
    >
      {children}
    </KeypadScrollView>
  ) : (
    <OverlayInsetProvider value={below}>
      <View style={{ flex: 1, paddingTop: covered + (title ? t.space.lg : t.space.md), ...pad }}>{children}</View>
    </OverlayInsetProvider>
  );
  return (
    <Animated.View style={[{ flex: 1, backgroundColor: t.colors.canvas }, scroll ? null : shrinking]}>
      {title ? (
        <>
          <BlurTargetView ref={page} style={{ flex: 1, backgroundColor: t.colors.canvas }}>
            <Ground />
            {content}
          </BlurTargetView>
          <FloatingHeader title={title} mark={mark} about={about} action={action} root={root} over={page} height={glass} onHeight={setGlass} />
        </>
      ) : (
        <>
          <Ground />
          {content}
          <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top + t.space.lg, ...edgeFade(t, 'top') }} />
        </>
      )}
      {dock || ofTab ? null : <PageFoot />}
      {foot ? (
        <Animated.View
          pointerEvents={dock ? 'auto' : 'box-none'}
          onLayout={(e) => setFooterHeight(e.nativeEvent.layout.height)}
          style={[
            {
              ...pad,
              paddingTop: dock ? t.space.md : t.space.lg,
              paddingBottom: rest,
            },
            { position: 'absolute', left: 0, right: 0, bottom: 0, ...(dock ? dockLook(t) : edgeFade(t, 'bottom')) },
            riding,
          ]}
        >
          {dock ? <DockRoom height={footerHeight} /> : null}
          {foot}
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}
