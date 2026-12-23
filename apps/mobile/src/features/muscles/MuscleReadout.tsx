import { View } from 'react-native';
import { muscleSlugLabel, topLevelGroupIdOf, type MuscleSlug } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { Chip } from '../../ui/Chip';
import { ChipRow } from '../../ui/ChipRow';
import { Body, Label } from '../../ui/Text';
import { paletteOf, slugsOf } from './looks';
import { groupOf, type Selection } from './selection';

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
  // The group of the front muscle first, then the pile: the chosen group itself when the pile starts elsewhere.
  const top = topLevelGroupIdOf(layers[0]!);
  return (
    <View style={{ gap: t.space.sm }}>
      <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'baseline', gap: t.space.sm }}>
        <View style={{ flex: 1 }}>
          {chosen.kind === 'muscle' ? <Label>{muscleSlugLabel(group)}</Label> : null}
          <Body weight="700">{muscleSlugLabel(chosen.kind === 'group' ? chosen.id : chosen.slug)}</Body>
        </View>
        <Label tone={mine > 0 ? 'accent' : 'muted'}>{mine > 0 ? `${share < 1 ? 'Under 1' : Math.round(share)}% of the work` : none}</Label>
      </View>
      <ChipRow accessibilityLabel="Muscles under your finger, from the skin in">
        <Chip label={`All ${muscleSlugLabel(top).toLowerCase()}`} active={chosen.kind === 'group' && chosen.id === top} onPress={() => onSelect({ ...selection, chosen: { kind: 'group', id: top } })} />
        {layers.map((slug) => (
          <Chip key={slug} label={muscleSlugLabel(slug)} active={chosen.kind === 'muscle' && chosen.slug === slug} onPress={() => onSelect({ ...selection, chosen: { kind: 'muscle', slug } })} />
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
