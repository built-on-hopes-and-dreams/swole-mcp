import { useRef, useState, type PropsWithChildren, type ReactNode } from 'react';
import { KeyboardAvoidingView, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { useOverlayInset } from './overlayInset';

/**
 * Standard screen: canvas background, safe areas, keyboard-aware scroll, and an optional footer
 * pinned under the content (primary action). Top inset sits on the container so nothing scrolls
 * under the status bar. Scroll content and the footer clear anything floating at the bottom (the
 * In progress workout bar, ui/overlayInset); a non-scrolling screen's own list does that itself.
 * When the content runs under the footer, a hairline and a little air separate the two, so the
 * last card never looks glued to the button.
 */
export function Screen({ children, footer, scroll = true }: PropsWithChildren<{ footer?: ReactNode; scroll?: boolean }>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const overlay = useOverlayInset();
  const pad = { paddingHorizontal: t.space.lg };
  const size = useRef({ viewport: 0, content: 0 });
  const [under, setUnder] = useState(false);
  const measure = () => setUnder(size.current.content > size.current.viewport + 1);
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: t.colors.canvas, paddingTop: insets.top }}>
      {scroll ? (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          onLayout={(e) => {
            size.current.viewport = e.nativeEvent.layout.height;
            measure();
          }}
          onContentSizeChange={(_w, h) => {
            size.current.content = h;
            measure();
          }}
          contentContainerStyle={{ flexGrow: 1, paddingTop: t.space.md, paddingBottom: t.space.lg + (footer ? 0 : overlay), ...pad }}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={{ flex: 1, paddingTop: t.space.md, ...pad }}>{children}</View>
      )}
      {footer ? (
        <View
          style={{
            ...pad,
            paddingTop: under ? t.space.md : t.space.sm,
            paddingBottom: Math.max(insets.bottom + t.space.md, overlay),
            borderTopWidth: 1,
            borderColor: under ? t.colors.line : 'transparent',
          }}
        >
          {footer}
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}
