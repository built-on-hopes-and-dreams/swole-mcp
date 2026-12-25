import { View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { Avatar } from './Avatar';
import { FIXED_TEXT_MAX } from './cellSize';
import { accentFill, glow } from './energy';
import { Medal, type MedalRank } from './Medal';
import { inner } from './nest';
import { Figure, Label } from './Text';

export interface PodiumPlace {
  key: string;
  name: string;
  picture: string | null;
  /** 1 to 3; people who did the same share one, and stand as high. */
  place: MedalRank;
  value: string;
  unit: string;
}

/** Each place's step and picture, px: the first is what the eye meets. */
const STEP = { 1: 104, 2: 88, 3: 76 } as const;
const PICTURE = { 1: 68, 2: 52, 3: 52 } as const;

/** The first three of a ranking, the first in the middle and highest, lit. Steps no one stands on yet stay low and empty. Screen readers hear them in order. */
export function Podium({ places }: { places: readonly PodiumPlace[] }) {
  const t = useTheme();
  const [first, second, third] = places;
  return (
    <View
      accessible
      accessibilityLabel={places.map((p) => `${p.place}. ${p.name}, ${p.value} ${p.unit}`).join('; ')}
      style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.space.sm }}
    >
      <Step at={second} empty={STEP[2]} />
      <Step at={first} empty={STEP[1]} />
      <Step at={third} empty={STEP[3]} />
    </View>
  );
}

function Step({ at, empty }: { at: PodiumPlace | undefined; empty: number }) {
  const t = useTheme();
  // On the card's own corner, its padding in.
  const step = { height: at ? STEP[at.place] : empty, borderRadius: inner(t.radius.lg, t.space.md), borderCurve: 'continuous' } as const;
  if (!at) return <View style={{ flex: 1, ...step, backgroundColor: t.colors.raised, opacity: 0.5 }} />;
  const lit = at.place === 1;
  const picture = PICTURE[at.place];
  return (
    <View style={{ flex: 1, gap: t.space.sm }}>
      <View style={{ alignItems: 'center', gap: t.space.xs }}>
        <View>
          <Avatar uri={at.picture} size={picture} />
          <View style={{ position: 'absolute', right: -t.space.xs, bottom: -t.space.xs, padding: 3, borderRadius: t.radius.pill, backgroundColor: t.colors.surface }}>
            <Medal rank={at.place} size={18} />
          </View>
        </View>
        <Label tone="ink" numberOfLines={1} style={{ fontWeight: '700', maxWidth: '100%', marginTop: t.space.xs }}>
          {at.name}
        </Label>
      </View>
      <View style={{ ...step, alignItems: 'center', justifyContent: 'center', ...(lit ? { ...accentFill(t), ...glow(t, 'sm') } : { backgroundColor: t.colors.raised }) }}>
        <Figure size={lit ? t.type.hero : t.type.stat} tone={lit ? 'onAccent' : 'ink'} numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX}>
          {at.value}
        </Figure>
        <Label tone={lit ? 'onAccent' : 'muted'} numberOfLines={1} maxFontSizeMultiplier={FIXED_TEXT_MAX}>
          {at.unit}
        </Label>
      </View>
    </View>
  );
}
