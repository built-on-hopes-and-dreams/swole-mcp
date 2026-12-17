import type { ComponentProps, ComponentType, ReactElement, ReactNode } from 'react';
import { Pressable, StyleSheet, View, type ViewProps } from 'react-native';
import RNCMaskedView from '@react-native-masked-view/masked-view';
import Animated, { useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { withAlpha, type GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { haptic } from '../lib/haptics';
import { litShare } from '../navigation/tabs';
import { useTabProgress } from '../navigation/tabProgress';
import { accentFill, glow } from './energy';
import { Label } from './Text';

// The library's class typings predate React 19's JSX types; these are its props as it documents them.
const MaskedView = RNCMaskedView as unknown as ComponentType<ViewProps & { maskElement: ReactElement; androidRenderingMode?: 'software' | 'hardware' }>;

/** Height of the pane above the bottom safe area. Overlays docked above it add this. */
export const CONTROL_PANE_HEIGHT = 64;
/** How far the raised button stands above the pane's top edge. */
export const CONTROL_PANE_LIFT = 18;
const LIFT = CONTROL_PANE_LIFT;
/** Raised button size, including its 4 px notch ring. Fits LIFT + pane exactly with its label. */
const RAISED = 56;

/**
 * Bottom control pane: a solid surface docked to the bottom edge holding the app's sections.
 * One button can stand raised in the middle, set into a canvas-coloured notch. Glyphs and labels
 * are muted; the selected tab is lit by a spotlight that only colours them: a band of the accent,
 * soft at its edges, seen through their shapes (a mask, not a patch of light), that slides with the
 * tab pager as a finger swipes, so mid-swipe it lights part of one tab and part of the next
 * (ADR 0042). The raised button's accent fill, its glow and its onAccent glyph fade in and out with
 * the same spotlight. Switching section gives a firm haptic (ADR 0032).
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
  /** The tab's place in the pane, left to right, as the pager counts it: where the spotlight lights it. */
  index: number;
  raised?: boolean;
  /** Count of things waiting in this section; 0 shows nothing. */
  badge?: number;
  /** Set by expo-router's TabTrigger (asChild). */
  isFocused?: boolean;
};

/** One button in the ControlPane. Accepts the props TabTrigger passes with `asChild`. */
export function PaneButton({ label, glyph, index, raised = false, badge = 0, isFocused = false, ...props }: PaneButtonProps & { href?: string; style?: unknown }) {
  // TabTrigger also hands over its own style and a web href; the pane sets its own layout.
  const { href: _href, style: _style, onPress, ...press } = props;
  const t = useTheme();
  const progress = useTabProgress();
  const width = useSharedValue(0);
  const lit = useAnimatedStyle(() => ({ opacity: litShare(progress.value, index) }));
  const unlit = useAnimatedStyle(() => ({ opacity: 1 - litShare(progress.value, index) }));

  /**
   * The button's face, laid out the same twice: in its own colours, and as the spotlight's mask
   * (`mask`), where only the shapes to colour are drawn (the glyph and the label; not the raised
   * button, which lights by its fill, nor the count).
   */
  const face = (mask: boolean, pressed: boolean) => {
    const muted = mask ? '#000000' : t.colors.inkMuted;
    return (
      <>
        {raised ? (
          mask ? (
            <View style={{ width: RAISED, height: RAISED, marginBottom: 1 }} />
          ) : (
            <View
              style={{
                width: RAISED,
                height: RAISED,
                borderRadius: t.radius.md + 4,
                borderWidth: 4,
                borderColor: t.colors.canvas,
                backgroundColor: pressed ? t.colors.line : t.colors.raised,
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: 1,
              }}
            >
              {/* Lit: the accent fill and its glow, and the glyph in onAccent, as the spotlight reaches it. */}
              <Animated.View
                pointerEvents="none"
                style={[{ position: 'absolute', top: -4, left: -4, right: -4, bottom: -4, borderRadius: t.radius.md + 4, borderWidth: 4, borderColor: t.colors.canvas, ...accentFill(t, pressed), ...glow(t, pressed ? 'sm' : 'md') }, lit]}
              />
              <Animated.View style={unlit}>
                <Glyph name={glyph} size={26} color={t.colors.ink} />
              </Animated.View>
              <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }, lit]}>
                <Glyph name={glyph} size={26} color={t.colors.onAccent} />
              </Animated.View>
            </View>
          )
        ) : (
          <View
            style={{
              width: 44,
              height: 30,
              borderRadius: t.radius.pill,
              backgroundColor: !mask && pressed ? t.colors.raised : 'transparent',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: 4,
            }}
          >
            <Glyph name={glyph} size={22} color={muted} />
            {!mask && badge ? <Dot count={badge} /> : null}
          </View>
        )}
        <Label numberOfLines={1} style={{ fontWeight: '700', color: muted }}>
          {label}
        </Label>
      </>
    );
  };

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
      onLayout={(e) => {
        width.value = e.nativeEvent.layout.width;
      }}
      style={{ flex: 1, height: raised ? CONTROL_PANE_HEIGHT + LIFT : CONTROL_PANE_HEIGHT }}
    >
      {({ pressed }) => (
        <Spotlight index={index} width={width} mask={<Column>{face(true, pressed)}</Column>}>
          <Column>{face(false, pressed)}</Column>
        </Spotlight>
      )}
    </Pressable>
  );
}

/** A button's face, standing on the pane's bottom edge. */
function Column({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: t.space.sm }}>{children}</View>;
}

/**
 * The accent band over a button's face, seen only through `mask`. The band is one button wide, solid
 * in the middle and fading out at its edges, and sits as far across as the pager is from this tab, so
 * at rest it covers its own tab whole and mid-swipe it is shared by two (ADR 0042). It moves on the UI
 * thread; nothing re-renders as it does.
 */
function Spotlight({ index, width, mask, children }: { index: number; width: SharedValue<number>; mask: ReactNode; children: ReactNode }) {
  const t = useTheme();
  const progress = useTabProgress();
  const band = useAnimatedStyle(() => ({ width: width.value, transform: [{ translateX: (progress.value - index) * width.value }] }));
  const edge = withAlpha(t.colors.accent, 0);
  return (
    <View style={{ flex: 1 }}>
      {children}
      <MaskedView
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={StyleSheet.absoluteFill}
        maskElement={<View style={{ flex: 1 }}>{mask}</View>}
      >
        <Animated.View
          style={[
            {
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: 0,
              backgroundImage: `linear-gradient(90deg, ${edge} 0%, ${t.colors.accent} ${BAND_EDGE}%, ${t.colors.accent} ${100 - BAND_EDGE}%, ${edge} 100%)`,
            },
            band,
          ]}
        />
      </MaskedView>
    </View>
  );
}

/** How much of the spotlight's width, at each side, fades from nothing to the full accent (%). */
const BAND_EDGE = 10;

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
