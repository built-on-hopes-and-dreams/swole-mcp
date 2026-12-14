import type { PropsWithChildren, ReactNode } from 'react';
import { KeyboardAvoidingView, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { useOverlayInset } from './overlayInset';

/**
 * Standard screen: canvas background, safe areas, keyboard-aware scroll, and an optional footer
 * pinned under the content (primary action). Top inset sits on the container so nothing scrolls
 * under the status bar. Scroll content and the footer clear anything floating at the bottom (the
 * In progress workout bar, ui/overlayInset); a non-scrolling screen's own list does that itself.
 */
export function Screen({ children, footer, scroll = true }: PropsWithChildren<{ footer?: ReactNode; scroll?: boolean }>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const overlay = useOverlayInset();
  const pad = { paddingHorizontal: t.space.lg };
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: t.colors.canvas, paddingTop: insets.top }}>
      {scroll ? (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ flexGrow: 1, paddingTop: t.space.md, paddingBottom: t.space.lg + (footer ? 0 : overlay), ...pad }}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={{ flex: 1, paddingTop: t.space.md, ...pad }}>{children}</View>
      )}
      {footer ? <View style={{ ...pad, paddingTop: t.space.sm, paddingBottom: Math.max(insets.bottom + t.space.md, overlay) }}>{footer}</View> : null}
    </KeyboardAvoidingView>
  );
}
