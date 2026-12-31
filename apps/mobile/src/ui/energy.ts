import { useCallback, useState } from 'react';
import { Pressable, type GestureResponderEvent, type PressableProps, type TextStyle, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { withAlpha } from '@swole/shared';
import type { Theme } from '../theme/ThemeProvider';

/** Laid over a part to light it: an agent's change, a key under the finger. */
export const litOver = (t: Theme, radius: number): ViewStyle => ({
  position: 'absolute',
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  backgroundColor: t.colors.accentSoft,
  borderWidth: t.effects.stroke,
  borderColor: t.colors.accent,
  borderRadius: radius,
});

/**
 * The kit's shared energy effects (ADR 0032), so every lit thing looks the same: the accent
 * gradient, the glow it throws, and the spring a pressed control gives. Built on React Native's
 * own `backgroundImage` gradients and `boxShadow` (new architecture), so nothing native is added.
 */

/**
 * A solid accent fill swept into accentEnd at the theme's gradient angle: primary actions, the
 * selected section, progress fills. `pressed` flattens it to accentEnd, so a press shows even
 * with reduced motion, when nothing moves.
 */
export const accentFill = (t: Theme, pressed = false): ViewStyle =>
  pressed
    ? { backgroundColor: t.colors.accentEnd }
    : {
        backgroundColor: t.colors.accent,
        backgroundImage: `linear-gradient(${t.effects.gradientAngle}deg, ${t.colors.accent}, ${t.colors.accentEnd})`,
      };

/** The accent's soft tint as a fill nothing shows through, for what floats over a page. */
export const softFill = (t: Theme): ViewStyle => ({ backgroundColor: t.colors.raised, backgroundImage: `linear-gradient(${t.colors.accentSoft}, ${t.colors.accentSoft})` });

/** The page fading toward a screen's edge, under what stands there (the status bar, the footer) and never cut off. */
export const edgeFade = (t: Theme, edge: 'top' | 'bottom'): ViewStyle => ({
  backgroundImage: `linear-gradient(${edge === 'top' ? 0 : 180}deg, ${withAlpha(t.colors.canvas, 0)}, ${withAlpha(t.colors.canvas, t.effects.edgeShade)}${edge === 'top' ? ' 50%' : ''})`,
});

/** The page gone behind what stands at the screen's foot (the phone's own buttons): it fades over the first `fade` px and nothing of it shows below them. */
export const footFade = (t: Theme, fade: number): ViewStyle => ({
  backgroundImage: `linear-gradient(180deg, ${withAlpha(t.colors.canvas, 0)}, ${t.colors.canvas} ${fade}px)`,
});

/** What lifts a thing off the page: a soft shadow under it and a faint light along its top edge. */
const lift = (t: Pick<Theme, 'colors' | 'effects'>) => `0 ${t.effects.elevation.drop}px ${t.effects.elevation.blur}px ${t.colors.shade}, inset 0 1px 0 ${t.colors.topLight}`;

/** The one look of every card, group and tile (ADR 0074): a rounded surface raised off the page, never outlined. */
export const cardLook = (t: Theme, pressed = false): ViewStyle => ({
  borderRadius: t.radius.lg,
  borderCurve: 'continuous',
  backgroundColor: pressed ? t.colors.raised : t.colors.surface,
  boxShadow: lift(t),
});

/**
 * The one card a page opens on (ui/Card `aura`): the accent gradient and its neighbours washed across its own surface, deepest in the two
 * upper corners, fading before the words, and a hint of the same light at its edge. Still, and drawn by the phone once, so it costs nothing while
 * the page scrolls.
 */
export const auraLook = (t: Pick<Theme, 'colors' | 'effects'>): ViewStyle => {
  const { wash, corner, corners, hint } = t.effects.aura;
  const [before, from, to, after] = t.colors.aura;
  const lit = (at: string, color: string) => `radial-gradient(circle ${corners}px at ${at} 0%, ${withAlpha(color, corner)} 0%, ${withAlpha(color, 0)} 100%)`;
  const across = [from, to, after, before].map((color) => withAlpha(color, wash)).join(', ');
  const light = (x: number, color: string) => `${x}px 0 ${hint.reach}px ${withAlpha(color, hint.strength)}`;
  return {
    backgroundImage: `${lit('0%', from)}, ${lit('100%', after)}, linear-gradient(${t.effects.gradientAngle}deg, ${across})`,
    boxShadow: [lift(t), light(-hint.reach / 4, from), light(hint.reach / 4, after)].join(', '),
  };
};

/** A thin upright line between two sides of a card, gone toward its ends. */
export const middleLine = (t: Theme): ViewStyle => {
  const none = withAlpha(t.colors.line, 0);
  return { width: t.effects.hairline, backgroundImage: `linear-gradient(180deg, ${none}, ${t.colors.line} 25%, ${t.colors.line} 75%, ${none})` };
};

/** A panel along the bottom edge that the page scrolls under and never shows through (ui/Screen `dock`). */
export const dockLook = (t: Theme): ViewStyle => ({
  borderTopLeftRadius: t.radius.lg,
  borderTopRightRadius: t.radius.lg,
  borderCurve: 'continuous',
  backgroundColor: t.colors.surface,
  boxShadow: `0 -${t.effects.elevation.drop}px ${t.effects.elevation.blur}px ${t.colors.shade}, inset 0 1px 0 ${t.colors.topLight}`,
});

/** One row's part of such a surface, in a list too long to stand on one (ui/FormGroup GroupSlice): only its first and last row are rounded, and no shadow, which would fall on the row above. */
export const sliceLook = (t: Theme, first: boolean, last: boolean): ViewStyle => ({
  borderTopLeftRadius: first ? t.radius.lg : 0,
  borderTopRightRadius: first ? t.radius.lg : 0,
  borderBottomLeftRadius: last ? t.radius.lg : 0,
  borderBottomRightRadius: last ? t.radius.lg : 0,
  borderCurve: 'continuous',
  overflow: 'hidden',
  backgroundColor: t.colors.surface,
});

/**
 * A raised pill of drawn glass on a card, for rows that scroll and slide by the dozen (ADR 0082): light falling from
 * its top edge, a thin rim and a small shadow, with nothing blurred, so it costs no more than a plain fill. `lit`: a
 * colour in the glass (a done set's green).
 */
export const glassRow = (t: Theme, radius: number, lit?: string): ViewStyle => ({
  borderRadius: radius,
  backgroundColor: t.colors.raised,
  backgroundImage: lit ? `linear-gradient(180deg, ${withAlpha(lit, t.effects.doneTint.from)}, ${withAlpha(lit, t.effects.doneTint.to)})` : `linear-gradient(180deg, ${t.colors.glass}, transparent)`,
  borderWidth: t.effects.hairline,
  borderColor: lit ? withAlpha(lit, t.effects.typeBox.border) : t.colors.glassEdge,
  boxShadow: `0 ${t.effects.rowLift.drop}px ${t.effects.rowLift.blur}px ${t.colors.shade}, inset 0 1px 0 ${t.colors.glassEdge}`,
});

/** Light thrown around a lit thing, in the theme's glow colour, at one of the theme's glow sizes. */
export const glow = (t: Theme, size: keyof Theme['effects']['glow']): ViewStyle => ({ boxShadow: `0 0 ${t.effects.glow[size]}px ${t.colors.glow}` });

/** The same light thrown by text: a lit hero number. */
export const textGlow = (t: Theme, size: keyof Theme['effects']['glow']): TextStyle => ({
  textShadowColor: t.colors.glow,
  textShadowRadius: t.effects.glow[size],
  textShadowOffset: { width: 0, height: 0 },
});

/** The spring itself: down on touch, back with a little overshoot on release; still with reduced motion. */
function usePressPop(t: Theme) {
  const reduce = useReducedMotion();
  const scale = useSharedValue(1);
  const onPressIn = useCallback(() => {
    if (!reduce) scale.value = withTiming(t.motion.pressScale, { duration: t.motion.fast });
  }, [reduce, scale, t.motion.pressScale, t.motion.fast]);
  // Always comes back to full size, even if reduced motion was turned on while it was held.
  const onPressOut = useCallback(() => {
    scale.value = reduce ? 1 : withSpring(1, t.motion.pop);
  }, [reduce, scale, t.motion.pop]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return { onPressIn, onPressOut, style };
}

/** A Pressable whose face can carry usePressed's spring style. */
export const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * A press that gives, for an AnimatedPressable: the control springs down on touch and back on
 * release (still with reduced motion, when its pressed colour is what shows). Returns the
 * pressed state to colour it by, handlers that keep the caller's onPressIn and onPressOut, and the
 * spring style to put last in its style array.
 */
export function usePressed(t: Theme, { onPressIn, onPressOut }: Pick<PressableProps, 'onPressIn' | 'onPressOut'>) {
  const pop = usePressPop(t);
  const [pressed, setPressed] = useState(false);
  return {
    pressed,
    style: pop.style,
    handlers: {
      onPressIn: (e: GestureResponderEvent) => {
        setPressed(true);
        pop.onPressIn();
        onPressIn?.(e);
      },
      onPressOut: (e: GestureResponderEvent) => {
        setPressed(false);
        pop.onPressOut();
        onPressOut?.(e);
      },
    },
  };
}
