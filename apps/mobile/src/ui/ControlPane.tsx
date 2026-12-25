import { useEffect, useMemo, useRef, useState, type ComponentType, type ReactElement, type ReactNode } from 'react';
import { Animated, Pressable, StyleSheet, View, type ViewProps } from 'react-native';
import RNCMaskedView from '@react-native-masked-view/masked-view';
import type { MaterialTopTabBarProps } from 'expo-router/js-top-tabs';
import { withAlpha, type GlyphSlot } from '@swole/shared';
import { Glyph, useTheme } from '../theme/ThemeProvider';
import { haptic } from '../lib/haptics';
import { TABS, type TabName } from '../navigation/tabs';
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
/** How much of the spotlight's width, at each side, fades from nothing to the full accent (%). */
const BAND_EDGE = 10;

/**
 * Bottom control pane: the tab bar of the app's tabs (ADR 0018, 0042), a solid surface
 * floating over the page at the bottom edge, holding the sections; what lies beside its corners and its raised button is the page. One button can stand raised in the middle, set
 * into a ring of the pane's own surface.
 *
 * Glyphs and labels are muted; the selected tab is lit by a spotlight that only colours them: a band
 * of the accent, soft at its edges, seen through their shapes (a mask, not a patch of light). The
 * band is placed by the tab view's own `position` (the pager's page, driven natively while it moves to
 * the tab tapped), so it moves with the screen. The raised button's accent fill, its glow
 * and its onAccent glyph fade with the same position. Switching section gives a firm haptic (ADR 0032).
 *
 * The outer view is LIFT taller than the surface and transparent on top, so the raised button
 * sits inside its parent's bounds: Android doesn't deliver touches outside a parent's bounds.
 */
export function ControlPane({ state, emitter, position, jumpTo, insets, badges }: MaterialTopTabBarProps & { badges: Partial<Record<TabName, number>> }) {
  const t = useTheme();
  // One button's width: the band is one button wide and moves a button per tab.
  const [width, setWidth] = useState(0);

  // Per button, built once per position and width: how lit it is, and how far the band is from it.
  const count = state.routes.length;
  const spot = useMemo(
    () =>
      Array.from({ length: count }, (_, index) => ({
        lit: position.interpolate({ inputRange: [index - 1, index, index + 1], outputRange: [0, 1, 0], extrapolate: 'clamp' }),
        band: width ? Animated.multiply(Animated.subtract(position, index), width) : null,
      })),
    [position, width, count],
  );

  // Another section opened: a tap, Back, or a link.
  const shown = useRef(state.index);
  useEffect(() => {
    if (shown.current === state.index) return;
    shown.current = state.index;
    haptic('go');
  }, [state.index]);

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: CONTROL_PANE_HEIGHT + LIFT + insets.bottom, justifyContent: 'flex-end' }}>
      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: CONTROL_PANE_HEIGHT + insets.bottom,
          backgroundColor: t.colors.surface,
          borderTopLeftRadius: t.radius.lg,
          borderTopRightRadius: t.radius.lg,
          boxShadow: `0 -${t.effects.elevation.drop}px ${t.effects.elevation.blur}px ${t.colors.shade}`,
        }}
      />
      <View
        accessibilityRole="tablist"
        pointerEvents="box-none"
        onLayout={(e) => setWidth(e.nativeEvent.layout.width / state.routes.length)}
        style={{ flexDirection: 'row', alignItems: 'flex-end', paddingBottom: insets.bottom }}
      >
        {state.routes.map((route, index) => {
          const tab = TABS.find((x) => x.name === route.name);
          if (!tab) throw new Error(`No pane button for tab route "${route.name}"; add it to navigation/tabs.ts.`);
          return (
            <PaneButton
              key={route.name}
              label={tab.label}
              glyph={tab.glyph}
              raised={'raised' in tab && tab.raised}
              badge={badges[tab.name] ?? 0}
              focused={state.index === index}
              lit={spot[index]!.lit}
              band={spot[index]!.band}
              width={width}
              onPress={() => {
                const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!event.defaultPrevented) jumpTo(route.key);
              }}
              onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}
            />
          );
        })}
      </View>
    </View>
  );
}

/** One button in the ControlPane. */
function PaneButton({
  label,
  glyph,
  raised,
  badge,
  focused,
  lit,
  band,
  width,
  onPress,
  onLongPress,
}: {
  label: string;
  glyph: GlyphSlot;
  raised: boolean;
  /** Count of things waiting in this section; 0 shows nothing. */
  badge: number;
  focused: boolean;
  /** How lit this tab is: 1 under the pager, 0 a tab or more away. */
  lit: Animated.AnimatedInterpolation<number>;
  /** How far across the spotlight sits from this button (px), or null before the pane is measured. */
  band: Animated.AnimatedInterpolation<number> | null;
  width: number;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const t = useTheme();
  const unlit = useMemo(() => Animated.subtract(1, lit), [lit]);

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
                borderRadius: t.radius.lg + 4,
                borderWidth: 4,
                borderColor: t.colors.surface,
                backgroundColor: pressed ? t.colors.line : t.colors.raised,
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: 1,
              }}
            >
              {/* Lit: the accent fill and its glow, and the glyph in onAccent, as the spotlight reaches it. */}
              <Animated.View
                pointerEvents="none"
                style={{ position: 'absolute', top: -4, left: -4, right: -4, bottom: -4, borderRadius: t.radius.lg + 4, borderWidth: 4, borderColor: t.colors.surface, ...accentFill(t, pressed), ...glow(t, pressed ? 'sm' : 'md'), opacity: lit }}
              />
              <Animated.View style={{ opacity: unlit }}>
                <Glyph name={glyph} size={26} color={t.colors.ink} />
              </Animated.View>
              <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', opacity: lit }]}>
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
      accessibilityState={{ selected: focused }}
      onPress={onPress}
      onLongPress={onLongPress}
      style={{ flex: 1, height: raised ? CONTROL_PANE_HEIGHT + LIFT : CONTROL_PANE_HEIGHT }}
    >
      {({ pressed }) => (
        <View style={{ flex: 1 }}>
          <Column>{face(false, pressed)}</Column>
          {band ? (
            <Spotlight band={band} width={width} mask={<Column>{face(true, pressed)}</Column>} />
          ) : null}
        </View>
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
 * The accent band over a button's face, seen only through `mask`: one button wide, solid in the
 * middle and fading out at its edges, `band` px across from the button (ADR 0042). Moved by the
 * native animated driver with the pager; nothing re-renders as it does.
 */
function Spotlight({ band, width, mask }: { band: Animated.AnimatedInterpolation<number>; width: number; mask: ReactElement }) {
  const t = useTheme();
  const edge = withAlpha(t.colors.accent, 0);
  return (
    <MaskedView
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
      maskElement={<View style={{ flex: 1 }}>{mask}</View>}
    >
      <Animated.View
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: 0,
          width,
          backgroundImage: `linear-gradient(90deg, ${edge} 0%, ${t.colors.accent} ${BAND_EDGE}%, ${t.colors.accent} ${100 - BAND_EDGE}%, ${edge} 100%)`,
          transform: [{ translateX: band }],
        }}
      />
    </MaskedView>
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
      <Label allowFontScaling={false} style={{ color: t.colors.onAccent, fontSize: 11, lineHeight: 14, fontWeight: '700' }}>{count > 99 ? '99+' : String(count)}</Label>
    </View>
  );
}
