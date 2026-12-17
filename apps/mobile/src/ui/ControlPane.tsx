import type { ComponentProps } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { haptic } from '../lib/haptics';
import { accentFill, glow } from './energy';
import { Label } from './Text';

/** Height of the pane above the bottom safe area. Overlays docked above it add this. */
export const CONTROL_PANE_HEIGHT = 64;
/** How far the raised button stands above the pane's top edge. */
export const CONTROL_PANE_LIFT = 18;
const LIFT = CONTROL_PANE_LIFT;
/** Raised button size, including its 4 px notch ring. Fits LIFT + pane exactly with its label. */
const RAISED = 56;

/**
 * Bottom control pane: a solid surface docked to the bottom edge holding the app's sections.
 * One button can stand raised in the middle, set into a canvas-coloured notch. The selected tab
 * takes the theme's accent on a soft accent pill (on the raised button: the accent gradient with
 * its glow, onAccent glyph); others are muted. Switching section gives a firm haptic (ADR 0032).
 *
 * The outer view is LIFT taller than the surface and transparent on top, so the raised button
 * sits inside its parent's bounds: Android doesn't deliver touches outside a parent's bounds.
 */
export function ControlPane({ children, ...rest }: ComponentProps<typeof View>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View {...rest} style={{ height: CONTROL_PANE_HEIGHT + LIFT + insets.bottom, justifyContent: 'flex-end' }}>
      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: CONTROL_PANE_HEIGHT + insets.bottom,
          backgroundColor: t.colors.surface,
          borderTopLeftRadius: t.radius.md,
          borderTopRightRadius: t.radius.md,
        }}
      />
      <View accessibilityRole="tablist" style={{ flexDirection: 'row', alignItems: 'flex-end', paddingBottom: insets.bottom }}>
        {children}
      </View>
    </View>
  );
}

type PaneButtonProps = Omit<ComponentProps<typeof Pressable>, 'children' | 'style'> & {
  label: string;
  glyph: GlyphSlot;
  raised?: boolean;
  /** Count of things waiting in this section; 0 shows nothing. */
  badge?: number;
  /** Set by expo-router's TabTrigger (asChild). */
  isFocused?: boolean;
};

/** One button in the ControlPane. Accepts the props TabTrigger passes with `asChild`. */
export function PaneButton({ label, glyph, raised = false, badge = 0, isFocused = false, ...props }: PaneButtonProps & { href?: string; style?: unknown }) {
  // TabTrigger also hands over its own style and a web href; the pane sets its own layout.
  const { href: _href, style: _style, onPress, ...press } = props;
  const t = useTheme();
  const tint = isFocused ? t.colors.accent : t.colors.inkMuted;
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={badge ? `${label}, ${badge} new` : label}
      accessibilityState={{ selected: isFocused }}
      {...press}
      onPress={(e) => {
        if (!isFocused) haptic('go');
        onPress?.(e);
      }}
      style={{ flex: 1, height: raised ? CONTROL_PANE_HEIGHT + LIFT : CONTROL_PANE_HEIGHT, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: t.space.sm }}
    >
      {({ pressed }) => (
        <>
          {raised ? (
            <View
              style={{
                width: RAISED,
                height: RAISED,
                borderRadius: t.radius.md + 4,
                borderWidth: 4,
                borderColor: t.colors.canvas,
                backgroundColor: pressed ? t.colors.line : t.colors.raised,
                ...(isFocused ? { ...accentFill(t, pressed), ...glow(t, pressed ? 'sm' : 'md') } : null),
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: 1,
              }}
            >
              <Glyph name={glyph} size={26} color={isFocused ? t.colors.onAccent : t.colors.ink} />
            </View>
          ) : (
            <View
              style={{
                width: 44,
                height: 30,
                borderRadius: t.radius.pill,
                backgroundColor: pressed ? t.colors.raised : isFocused ? t.colors.accentSoft : 'transparent',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: 4,
              }}
            >
              <Glyph name={glyph} size={22} color={tint} />
              {badge ? <Dot count={badge} /> : null}
            </View>
          )}
          <Label tone={isFocused ? 'accent' : 'muted'} numberOfLines={1} style={{ fontWeight: '700' }}>
            {label}
          </Label>
        </>
      )}
    </Pressable>
  );
}

/** The count on a section's button, capped so it stays one small pill. */
function Dot({ count }: { count: number }) {
  const t = useTheme();
  return (
    <View
      style={{
        position: 'absolute',
        top: -2,
        right: 2,
        minWidth: 18,
        height: 18,
        paddingHorizontal: 4,
        borderRadius: t.radius.pill,
        backgroundColor: t.colors.accent,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Label style={{ color: t.colors.onAccent, fontSize: 11, lineHeight: 14, fontWeight: '700' }}>{count > 99 ? '99+' : String(count)}</Label>
    </View>
  );
}
