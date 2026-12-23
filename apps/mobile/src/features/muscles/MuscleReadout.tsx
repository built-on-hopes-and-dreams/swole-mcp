import { View } from 'react-native';
import { muscleSlugLabel, topLevelGroupIdOf, type MuscleSlug } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { Chip } from '../../ui/Chip';
import { ChipRow } from '../../ui/ChipRow';
import { Body, Label } from '../../ui/Text';
import { paletteOf, slugsOf } from './looks';
import { groupOf, wholeOf, type Chosen, type Selection } from './selection';

/**
 * Under the 3D body: what is chosen and its part of the work, and every layer under the finger, from the
 * skin in, so a muscle that lies under others is one tap away. With nothing chosen, what the colours mean.
 */
export function MuscleReadout({ work, selection, onSelect, none }: { work: ReadonlyMap<MuscleSlug, number>; selection: Selection | null; onSelect: (s: Selection) => void; none: string }) {
  const t = useTheme();
  if (!selection) return <Key />;
  const { chosen, layers } = selection;
  const group = groupOf(chosen);
  let total = 0;
  for (const v of work.values()) total += v;
  let mine = 0;
  for (const slug of slugsOf(chosen)) mine += work.get(slug) ?? 0;
  const share = total > 0 ? (mine / total) * 100 : 0;
  // The group of the front muscle first, unless that muscle is all of it, then the pile.
  const top = wholeOf(topLevelGroupIdOf(layers[0]!));
  const chips = [...(top.kind === 'group' ? [top] : []), ...layers.map((slug) => ({ kind: 'muscle', slug }) as const)];
  const isChosen = (c: Chosen) => (c.kind === 'group' ? chosen.kind === 'group' && c.id === chosen.id : chosen.kind === 'muscle' && c.slug === chosen.slug);
  return (
    <View style={{ gap: t.space.sm }}>
      <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'baseline', gap: t.space.sm }}>
        <View style={{ flex: 1 }}>
          {chosen.kind === 'muscle' && wholeOf(group).kind === 'group' ? <Label>{muscleSlugLabel(group)}</Label> : null}
          <Body weight="700">{muscleSlugLabel(chosen.kind === 'group' ? chosen.id : chosen.slug)}</Body>
        </View>
        <Label tone={mine > 0 ? 'accent' : 'muted'}>{mine > 0 ? `${share < 1 ? 'Under 1' : Math.round(share)}% of the work` : none}</Label>
      </View>
      <ChipRow accessibilityLabel="Muscles under your finger, from the skin in" shown={Math.max(0, chips.findIndex(isChosen))}>
        {chips.map((c) => (
          <Chip
            key={c.kind === 'group' ? `all ${c.id}` : c.slug}
            label={c.kind === 'group' ? `All ${muscleSlugLabel(c.id).toLowerCase()}` : muscleSlugLabel(c.slug)}
            active={isChosen(c)}
            onPress={() => onSelect({ ...selection, chosen: c })}
          />
        ))}
      </ChipRow>
    </View>
  );
}

/** What the colours mean, and what the body does. */
function Key() {
  const t = useTheme();
  const { rest, worked } = paletteOf(t);
  return (
    <View style={{ gap: t.space.xs }}>
      <View accessible accessibilityLabel="Grey muscles had no work. The brighter a muscle, the more of the work it took." style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
        <Label>No work</Label>
        <View style={{ flex: 1, height: t.effects.rail, borderRadius: t.radius.pill, backgroundImage: `linear-gradient(90deg, ${rest}, ${worked})` }} />
        <Label>Most work</Label>
      </View>
      <Label>Drag to turn. Tap a muscle group, tap again for the muscle, and again for the one behind it.</Label>
    </View>
  );
}
