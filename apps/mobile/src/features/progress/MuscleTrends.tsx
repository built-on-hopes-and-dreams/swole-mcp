/**
 * Progress: which muscles' lifts are going up or down, on the 3D body (ADR 0122). The body and the marks under it are one reading
 * (`muscleStrength`), and the Strength cards read their lifts from the same lines, so neither can say other than the other. A muscle
 * chosen on the body or by its chip shows the lifts behind its colour; one that is grey, why. Props in, so render tests draw it.
 */
import { memo, useMemo, useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { MUSCLE_TOP_LEVEL_GROUP_IDS, muscleSlugLabel, verdictOf, type BodySide, type LiftLine, type MuscleSlug, type MuscleStrength, type ResolvedUnits, type SideWork, type StrengthReading, type Verdict, type Waiting } from '@swole/shared';
import { shortDate } from '../../lib/dates';
import { useTheme } from '../../theme/ThemeProvider';
import { Card } from '../../ui/Card';
import { Chip } from '../../ui/Chip';
import { NavList, NavRow } from '../../ui/NavRow';
import { SectionTitle } from '../../ui/SectionTitle';
import { Sparkline } from '../../ui/Sparkline';
import { Body, Label } from '../../ui/Text';
import { paletteOf, trendHeat } from '../muscles/looks';
import { MuscleBody } from '../muscles/MuscleBody';
import { LayerChips } from '../muscles/MuscleReadout';
import { groupOf, named, wholeOf, type Selection } from '../muscles/selection';
import { LINES_UP_TO, liftText, movedLift, type LiftView } from './lifts';
import { TrendMark } from './TrendMark';

/** Height of the body, px: as on Home. */
const HEIGHT = 400;

const ABOUT =
  'Green: the lifts that train this muscle are going up. Red: they are going down. Between the two: no clear change. Grey: no trend yet.\n\nIt compares your estimated 1-rep max in each lift from workout to workout. A lift trains several muscles together, so this is how strong your lifts are, not one muscle measured alone.';

const WORDS: Record<Verdict, string> = { up: 'Stronger', 'likely up': 'Probably stronger', unclear: 'No clear change', 'likely down': 'Probably weaker', down: 'Weaker' };

/** "Stronger, +6%"; how far only where it went somewhere. */
export function trendWords({ up, change }: Pick<StrengthReading, 'up' | 'change'>): string {
  const says = verdictOf(up);
  const by = Math.round(Math.abs(change) * 100);
  return says === 'unclear' ? WORDS[says] : `${WORDS[says]}, ${change < 0 ? '−' : '+'}${by < 1 ? 'under 1' : by}%`;
}

const workoutsText = (n: number) => `${n} ${n === 1 ? 'workout' : 'workouts'}`;

const WHY: Record<Waiting['why'], (w: Waiting) => string> = {
  few: (w) => `${workoutsText(w.workouts)} since ${shortDate(w.first)}`,
  stale: (w) => `Last trained ${shortDate(w.last)}`,
  light: () => 'Lower in the last workouts only',
};

export const MuscleTrends = memo(function MuscleTrends({ strength, days, units, liftOf, onOpen }: { strength: MuscleStrength; days: number; units: ResolvedUnits; /** A lift's name, picture and unit. */ liftOf: (id: string) => LiftView; onOpen: (id: string) => void }) {
  const t = useTheme();
  const [selection, setSelection] = useState<Selection | null>(null);
  const work = useMemo(() => new Map<MuscleSlug, SideWork>([...strength.muscles].map(([slug, s]) => [slug, { left: trendHeat(s.left?.up ?? null), right: trendHeat(s.right?.up ?? null) }])), [strength]);
  const groups = [...strength.groups].sort(([, a], [, b]) => b.up - a.up);
  // Trained, but not for long enough; one that no lift trains is only grey.
  const soon = MUSCLE_TOP_LEVEL_GROUP_IDS.filter((g) => !strength.groups.has(g) && strength.waiting.has(g));
  return (
    <View style={{ gap: t.space.md }}>
      <SectionTitle title="Strength by muscle" detail={`Last ${days / 7} weeks`} about={ABOUT} />
      <Card gap="md">
        <MuscleBody work={work} scale="trend" selection={selection} onSelect={setSelection} height={HEIGHT} label={groups.length ? `3D body. ${groups.map(([g, r]) => `${muscleSlugLabel(g)}: ${trendWords(r)}`).join('. ')}.` : '3D body. No muscle has a trend yet.'} />
        <Legend />
        {groups.length ? (
          <View accessibilityLabel="Muscles by trend" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
            {groups.map(([g, r]) => (
              <Chip key={g} mark={<TrendMark up={r.up} />} label={muscleSlugLabel(g)} accessibilityLabel={`${muscleSlugLabel(g)}, ${trendWords(r)}`} active={!!selection && groupOf(selection.chosen) === g} onPress={() => setSelection(named(g))} />
            ))}
          </View>
        ) : strength.first ? (
          <Body>{`First colours from ${shortDate(strength.first)}`}</Body>
        ) : null}
        {(groups.length || !strength.first) && soon.length ? <Label>{`No trend yet: ${soon.map((g) => muscleSlugLabel(g).toLowerCase()).join(', ')}`}</Label> : null}
      </Card>
      {selection ? <Why strength={strength} selection={selection} onSelect={setSelection} units={units} liftOf={liftOf} onOpen={onOpen} /> : null}
    </View>
  );
});

/** The colours from end to end, in words; grey stands apart, as it is no place on the way. */
function Legend() {
  const t = useTheme();
  const { rest, worked, mid, high } = paletteOf(t, 'trend');
  return (
    <View accessible accessibilityLabel="Red is weaker, green is stronger. Grey has no trend yet." style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: t.space.sm, rowGap: t.space.xs }}>
      <Label>Weaker</Label>
      <View style={{ flexGrow: 1, minWidth: 64, height: t.effects.rail, borderRadius: t.radius.pill, backgroundImage: `linear-gradient(90deg, ${worked}, ${mid}, ${high})` }} />
      <Label>Stronger</Label>
      <View style={{ width: t.effects.rail, height: t.effects.rail, borderRadius: t.radius.pill, backgroundColor: rest, marginLeft: t.space.sm }} />
      <Label>No trend yet</Label>
    </View>
  );
}

/** What is chosen: its words, its muscles to go through, and its lifts; each opens its own page. */
function Why({ strength, selection, onSelect, units, liftOf, onOpen }: { strength: MuscleStrength; selection: Selection; onSelect: (s: Selection) => void; units: ResolvedUnits; liftOf: (id: string) => LiftView; onOpen: (id: string) => void }) {
  const t = useTheme();
  const { chosen } = selection;
  const group = groupOf(chosen);
  const key = chosen.kind === 'group' ? chosen.id : chosen.slug;
  const sides = readingsOf(strength, selection);
  const lifts = new Map(sides.flatMap((s) => s.reading?.lifts ?? []).map((l) => [`${l.exerciseId} ${l.side}`, l] as const));
  const waiting = strength.waiting.get(key) ?? [];
  const passing = strength.passing.get(key) ?? [];
  return (
    <View style={{ gap: t.space.sm }}>
      <View accessibilityLiveRegion="polite">
        {chosen.kind === 'muscle' && wholeOf(group).kind === 'group' ? <Label>{muscleSlugLabel(group)}</Label> : null}
        <Body weight="700">{muscleSlugLabel(key)}</Body>
        {sides.length ? sides.map((s) => <Words key={s.side} {...s} />) : <Label>{waiting.length ? 'No trend yet' : passing.length ? `Only helps in ${passing.map((id) => liftOf(id).name).join(', ')}` : 'No lift with weight and reps trained it'}</Label>}
      </View>
      {selection.layers.length > 1 ? <LayerChips selection={selection} onSelect={onSelect} /> : null}
      {lifts.size || waiting.length ? (
        <NavList>
          {[...lifts].map(([id, l]) => (
            <LiftRow key={id} lift={liftOf(l.exerciseId)} side={l.side} line={l.line} units={units} onOpen={onOpen} />
          ))}
          {waiting.map((w) => {
            const l = liftOf(w.exerciseId);
            return <NavRow key={`${w.exerciseId} ${w.side}`} badge={l.glyph} title={nameOf(l, w.side)} detail={WHY[w.why](w)} onPress={() => onOpen(l.id)} />;
          })}
        </NavList>
      ) : null}
    </View>
  );
}

const SIDES: Record<BodySide, string> = { left: 'Left', right: 'Right' };
const nameOf = (l: LiftView, side: BodySide | null) => (side ? `${l.name}, ${side}` : l.name);

/** What is known of the choice: one reading, or one a side where the two sides' words differ or only one has any. */
function readingsOf(strength: MuscleStrength, { chosen }: Selection): { side: BodySide | null; reading: StrengthReading | null }[] {
  if (chosen.kind === 'group') {
    const reading = strength.groups.get(chosen.id);
    return reading ? [{ side: null, reading }] : [];
  }
  const m = strength.muscles.get(chosen.slug);
  if (!m) return [];
  // Alike to the word: one line, with the lifts of both behind it.
  if (m.left && m.right && trendWords(m.left) === trendWords(m.right)) return [{ side: null, reading: { ...m.left, lifts: [...m.left.lifts, ...m.right.lifts] } }];
  return (['left', 'right'] as const).map((side) => ({ side, reading: m[side] }));
}

function Words({ side, reading }: { side: BodySide | null; reading: StrengthReading | null }) {
  const t = useTheme();
  const says = reading ? trendWords(reading) : 'No trend yet';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
      {reading ? <TrendMark up={reading.up} /> : null}
      <Label tone="ink">{side ? `${SIDES[side]}: ${says.toLowerCase()}` : says}</Label>
    </View>
  );
}

/** A lift behind a colour: how far it went, from what to what, and over which days. */
function LiftRow({ lift: l, side, line, units, onOpen }: { lift: LiftView; side: BodySide | null; line: LiftLine; units: ResolvedUnits; onOpen: (id: string) => void }) {
  const t = useTheme();
  const roomy = useWindowDimensions().fontScale <= LINES_UP_TO;
  // Its dates stand above.
  const moved = movedLift(l, [], units, { ...line, held: false })!;
  const ends = `${liftText(l, line.startKg, units)} to ${liftText(l, line.endKg, units)}`;
  return (
    <NavRow
      badge={l.glyph}
      title={nameOf(l, side)}
      detail={`${shortDate(line.from)} to ${shortDate(line.to)}, ${workoutsText(line.workouts)}`}
      accessoryLabel={`${moved}, ${ends}`}
      below={
        <>
          <Body weight="700">{moved}</Body>
          <Label style={{ flexGrow: 1 }}>{ends}</Label>
          {roomy ? <Sparkline values={line.course} width={t.size.rowTrend.width} height={t.size.rowTrend.height} /> : null}
        </>
      }
      onPress={() => onOpen(l.id)}
    />
  );
}
