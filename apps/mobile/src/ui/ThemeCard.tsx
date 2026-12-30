import { Pressable, View } from 'react-native';
import { Glyph, Themed, useTheme, type Theme } from '../theme/ThemeProvider';
import { accentFill, cardLook } from './energy';
import { Ground } from './Ground';
import { inner } from './nest';
import { TargetRing } from './TargetRing';
import { Body } from './Text';

/**
 * A theme to choose: a small screen drawn in it, its colours as dots, its name, and a tick on the one in use. The
 * picture reads the theme's own values and is built with the app's own looks, so it can't drift from the theme.
 */
export function ThemeCard({ theme, on, onPress }: { theme: Theme; on: boolean; onPress: () => void }) {
  const t = useTheme();
  const c = theme.colors;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      accessibilityLabel={theme.name}
      style={({ pressed }) => ({ ...cardLook(t, pressed), flex: 1, padding: t.space.sm, gap: t.space.sm + t.space.xs, outlineWidth: on ? t.effects.stroke : 0, outlineColor: t.colors.accent })}
    >
      <Themed theme={theme}>
        <LittleScreen radius={inner(t.radius.lg, t.space.sm)} />
      </Themed>
      <View style={{ paddingHorizontal: t.space.sm, paddingBottom: t.space.sm, gap: t.space.sm + t.space.xs }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm, minHeight: t.space.lg }}>
          <Body weight="700" style={{ flex: 1 }}>{theme.name}</Body>
          {on ? (
            <View style={{ width: t.space.lg, height: t.space.lg, borderRadius: t.radius.pill, alignItems: 'center', justifyContent: 'center', ...accentFill(t) }}>
              <Glyph name="check" size={t.type.kickerGlyph} color={t.colors.onAccent} />
            </View>
          ) : null}
        </View>
        <View style={{ flexDirection: 'row', gap: t.space.xs }}>
          {[c.canvas, c.surface, c.ink, c.accent, c.accentEnd, c.done].map((color, i) => (
            <View key={i} style={{ width: DOT, height: DOT, borderRadius: t.radius.pill, backgroundColor: color, borderWidth: t.effects.hairline, borderColor: t.colors.line }} />
          ))}
        </View>
      </View>
    </Pressable>
  );
}

const DOT = 18;

/** Home in small, in the theme around it: the greeting, the button, a card with a ring and bars, the tabs. Words are strokes. */
function LittleScreen({ radius }: { radius: number }) {
  const t = useTheme();
  const c = t.colors;
  const word = (width: `${number}%`, height: number, color: string) => <View style={{ width, height, borderRadius: t.radius.pill, backgroundColor: color }} />;
  const card = { ...cardLook(t), borderRadius: t.radius.md } as const;
  const edge = t.space.sm + t.space.xxs;
  return (
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={{ height: 210, borderRadius: radius, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: c.canvas, borderWidth: t.effects.hairline, borderColor: c.line }}>
      <Ground scale={0.45} />
      <View style={{ flex: 1, padding: edge, gap: edge }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: t.space.xs }}>
          <View style={{ flex: 1, gap: t.space.xs }}>
            {word('38%', 4, c.inkMuted)}
            {word('66%', 9, c.ink)}
          </View>
          <View style={{ width: 20, height: 20, borderRadius: t.radius.pill, backgroundColor: c.raised }} />
        </View>
        <View style={{ height: 24, borderRadius: t.radius.pill, justifyContent: 'center', paddingHorizontal: edge, ...accentFill(t) }}>{word('40%', 5, c.onAccent)}</View>
        <View style={{ ...card, flexDirection: 'row', alignItems: 'center', gap: edge, padding: edge }}>
          <TargetRing share={0.68} size={40} stroke={5} accessibilityLabel="" />
          <View style={{ flex: 1, gap: t.space.sm }}>
            {([0.8, 0.55, 0.35] as const).map((share) => (
              <View key={share} style={{ height: 4, borderRadius: t.radius.pill, backgroundColor: c.raised }}>
                <View style={{ width: `${share * 100}%`, height: 4, borderRadius: t.radius.pill, ...accentFill(t) }} />
              </View>
            ))}
          </View>
        </View>
        <View style={{ ...card, padding: edge, gap: t.space.sm }}>
          {word('45%', 6, c.ink)}
          {word('70%', 4, c.inkMuted)}
        </View>
      </View>
      <View style={{ height: 30, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly', backgroundColor: c.surface, borderTopLeftRadius: t.radius.md, borderTopRightRadius: t.radius.md }}>
        {[0, 1, 2, 3, 4].map((i) => (
          <View key={i} style={i === 2 ? { width: 20, height: 20, marginTop: -14, borderRadius: t.radius.pill, ...accentFill(t) } : { width: 9, height: 9, borderRadius: t.radius.pill, backgroundColor: c.inkMuted }} />
        ))}
      </View>
    </View>
  );
}
