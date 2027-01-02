import { View } from 'react-native';
import { NO_WORK, addWork, mostUneven, muscleSlugLabel, sideText, topLevelGroupIdOf, totalWork, type MuscleSlug, type SideWork } from '@swole/shared';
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
export function MuscleReadout({ work, selection, onSelect, none }: { work: ReadonlyMap<MuscleSlug, SideWork>; selection: Selection | null; onSelect: (s: Selection) => void; none: string }) {
  const t = useTheme();
  if (!selection) return <Key work={work} />;
  const { chosen } = selection;
  const group = groupOf(chosen);
  let total = 0;
  for (const v of work.values()) total += totalWork(v);
  let sides = NO_WORK;
  for (const slug of slugsOf(chosen)) sides = addWork(sides, work.get(slug) ?? NO_WORK);
  const mine = totalWork(sides);
  // Named only where one side did more: even sides need no words.
  const uneven = sideText(sides);
  const share = total > 0 ? (mine / total) * 100 : 0;
  return (
    <View style={{ gap: t.space.sm }}>
      <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'baseline', gap: t.space.sm }}>
        <View style={{ flex: 1 }}>
          {chosen.kind === 'muscle' && wholeOf(group).kind === 'group' ? <Label>{muscleSlugLabel(group)}</Label> : null}
          <Body weight="700">{muscleSlugLabel(chosen.kind === 'group' ? chosen.id : chosen.slug)}</Body>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Label tone={mine > 0 ? 'accent' : 'muted'}>{mine > 0 ? `${share < 1 ? 'Under 1' : Math.round(share)}% of the work` : none}</Label>
          {uneven ? <Label tone="ink">{uneven}</Label> : null}
        </View>
      </View>
      <LayerChips selection={selection} onSelect={onSelect} />
    </View>
  );
}

/** The group of the front muscle, unless that muscle is all of it, then every layer under the finger, from the skin in. */
export function LayerChips({ selection, onSelect }: { selection: Selection; onSelect: (s: Selection) => void }) {
  const { chosen, layers } = selection;
  const top = wholeOf(topLevelGroupIdOf(layers[0]!));
  const chips = [...(top.kind === 'group' ? [top] : []), ...layers.map((slug) => ({ kind: 'muscle', slug }) as const)];
  const isChosen = (c: Chosen) => (c.kind === 'group' ? chosen.kind === 'group' && c.id === chosen.id : chosen.kind === 'muscle' && c.slug === chosen.slug);
  return (
    <ChipRow accessibilityLabel={selection.spot ? 'Muscles under your finger, from the skin in' : 'Its muscles'} shown={Math.max(0, chips.findIndex(isChosen))}>
      {chips.map((c) => (
        <Chip
          key={c.kind === 'group' ? `all ${c.id}` : c.slug}
          label={c.kind === 'group' ? `All ${muscleSlugLabel(c.id).toLowerCase()}` : muscleSlugLabel(c.slug)}
          active={isChosen(c)}
          onPress={() => onSelect({ ...selection, chosen: c })}
        />
      ))}
    </ChipRow>
  );
}

/** The body's colours from one end of their scale to the other. */
export function ScaleBar({ colors }: { colors: readonly string[] }) {
  const t = useTheme();
  return <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 64, height: t.effects.rail, borderRadius: t.radius.pill, backgroundImage: `linear-gradient(90deg, ${colors.join(', ')})` }} />;
}

/** What the colours mean and where one side did more (a shade is easy to miss). */
function Key({ work }: { work: ReadonlyMap<MuscleSlug, SideWork> }) {
  const t = useTheme();
  const uneven = mostUneven(work);
  const { rest, worked } = paletteOf(t);
  return (
    <View style={{ gap: t.space.xs }}>
      <View accessible accessibilityLabel="Grey muscles had no work. The stronger a muscle's colour, the more of the work it took." style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
        <Label>No work</Label>
        <ScaleBar colors={[rest, worked]} />
        <Label>Most work</Label>
      </View>
      {uneven ? (
        <Label tone="ink">
          {`Uneven: ${muscleSlugLabel(uneven.muscle)}, ${sideText(uneven.sides)!.toLowerCase()}${uneven.others ? `, and ${uneven.others} more` : ''}`}
        </Label>
      ) : null}
    </View>
  );
}
