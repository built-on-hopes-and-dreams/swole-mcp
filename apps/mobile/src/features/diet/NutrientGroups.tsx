import type { ReactNode } from 'react';
import { View } from 'react-native';
import { UNITS, groupNutrients, orderNutrients, type NutrientDef, type NutrientGroup, type NutrientId } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { CellField } from '../../ui/CellField';
import { Chip } from '../../ui/Chip';
import { ChipWrap } from '../../ui/ChipWrap';
import { FoldGroups } from '../../ui/FoldGroups';
import { usePlace } from '../../ui/FormGroup';
import { NumberCell } from '../../ui/NumberCell';
import { StatStrip } from '../../ui/StatStrip';
import { Body, Label } from '../../ui/Text';
import { energyText, grams, nutrientAmount, type DietUnits } from './format';

const ORDER = new Map(groupNutrients().flatMap((g) => g.nutrients).map((n, i) => [n.id, i]));

type Nutrient = NutrientDef & { id: NutrientId };
export type NutrientValues = Partial<Record<NutrientId, number>>;

/** How much of a nutrient there was. `listed`: by all of the food, some of it, or none of it (principle 3: missing is not zero). */
export interface Eaten {
  amount: number;
  /** What to compare with, in the same unit. */
  reference: number | null;
  listed: 'all' | 'some' | 'none';
}

/** On a group's line the group is named already and there is room for two or three. */
const short = (label: string) => label.replace(/ \(.*\)$| fatty acids$/, '').replace(/^Vitamin /, '');
/** Nothing is known of it: no food lists it, or those that do list none and the others don't say. */
const unknown = (e: Eaten) => e.listed === 'none' || (e.listed === 'some' && e.amount === 0);

/**
 * Nutrients, wherever they are read, typed in or chosen (ADR 0094): the shared groups, closed, each with what matters in
 * it on its line; one opens at a time, in place. This is the only place that lays them out: a screen says what it has.
 */
export function NutrientGroups(p: { units: DietUnits; hide?: boolean; only?: readonly string[] } & (
  | { /** Read. */ eaten: (id: NutrientId) => Eaten; /** Named on their groups' lines, in place of what a group leads with. */ pinned?: readonly string[] }
  | { /** Typed in. */ values: NutrientValues; onChange: (values: NutrientValues) => void; error?: { id: NutrientId; text: string } | null; /** Read from a label or a barcode: to be checked. */ read?: { ids: ReadonlySet<string>; from: string } }
  | { /** Chosen. */ picked: readonly string[]; onPick: (id: NutrientId) => void }
)) {
  const { units, hide = false } = p;
  const groups = groupNutrients(p.only);
  const list = (of: readonly Nutrient[], text: (n: Nutrient) => string) => of.map((n) => `${short(n.label)} ${text(n)}`.trim()).join(' · ');

  if ('eaten' in p) {
    const plus = (e: Eaten) => (e.listed === 'some' ? '+' : '');
    const hidden = (n: Nutrient) => hide && n.unit === 'J';
    const amount = (n: Nutrient, e = p.eaten(n.id)) => (unknown(e) ? '–' : nutrientAmount(n.id, e.amount, units, hide).replace(/ |$/, `${hidden(n) ? '' : plus(e)}$&`));
    const share = (n: Nutrient, e = p.eaten(n.id)) => (unknown(e) || hidden(n) || !e.reference ? null : `${Math.round((e.amount / e.reference) * 100)}%`);
    const says = (n: Nutrient, e = p.eaten(n.id)) =>
      `${n.label}, ${unknown(e) ? 'not known' : `${e.listed === 'some' ? 'at least ' : ''}${nutrientAmount(n.id, e.amount, units, hide)}${share(n, e) ? `, ${share(n, e)} of the reference` : ''}`}`;
    const leads = (g: NutrientGroup) => {
      const pins = g.nutrients.filter((n) => p.pinned?.includes(n.id));
      const lead = g.nutrients.filter((n) => g.lead.includes(n.id));
      return pins.length ? (g.id === 'macros' ? g.nutrients.filter((n) => lead.includes(n) || pins.includes(n)) : pins) : lead;
    };
    const brief = (n: Nutrient) => (n.unit === 'J' ? amount(n) : `${short(n.label)} ${g(n)}`);
    const g = (n: Nutrient) => (share(n) ? `${share(n)}${plus(p.eaten(n.id))}` : amount(n));
    // What isn't known of a line's own is said in words, once, not dash by dash.
    const line = (of: readonly Nutrient[]) => {
      const missing = of.filter((n) => unknown(p.eaten(n.id)));
      return [...of.filter((n) => !missing.includes(n)).map(brief), ...(missing.length ? [`${missing.map((n) => short(n.label)).join(', ')} not known`] : [])].join(' · ');
    };
    const all = groups.flatMap((x) => x.nutrients).map((n) => p.eaten(n.id));
    const notes = [
      all.some((e) => e.listed === 'some' && !unknown(e)) ? '+ at least: some of the food doesn’t list it' : null,
      all.some(unknown) ? '– not known' : null,
      all.some((e) => e.reference && !unknown(e)) ? '% of your daily reference' : null,
    ].filter(Boolean);
    return (
      <Under note={notes.join(' · ')}>
        <FoldGroups
          folds={groups.map((x) => ({
            id: x.id,
            title: x.label,
            summary: line(leads(x)),
            says: leads(x).map((n) => says(n)).join('. '),
            render: () => <Amounts rows={x.nutrients.map((n) => ({ n, amount: amount(n), share: share(n), says: says(n), strong: !!p.pinned?.includes(n.id), over: !hidden(n) && !!p.eaten(n.id).reference && p.eaten(n.id).amount > p.eaten(n.id).reference! }))} />,
          }))}
        />
      </Under>
    );
  }

  if ('values' in p)
    return (
      <Under note={p.read?.ids.size ? `The lit ones are ${p.read.from}. Check them.` : ''}>
      <FoldGroups
        first={groups[0]!.id}
        demand={p.error ? groups.find((x) => x.nutrients.some((n) => n.id === p.error!.id))!.id : null}
        folds={groups.map((x) => ({
          id: x.id,
          title: x.label,
          summary: list(x.nutrients.filter((n) => p.values[n.id] != null), (n) => nutrientAmount(n.id, p.values[n.id]!, units, hide)),
          render: (open) => <NutrientCells of={x.nutrients} group="nutrients" hidden={!open} values={p.values} units={units} onChange={p.onChange} error={p.error} lit={p.read?.ids} />,
        }))}
      />
      </Under>
    );

  return (
    <FoldGroups
      folds={groups.map((x) => ({
        id: x.id,
        title: x.label,
        summary: list(x.nutrients.filter((n) => p.picked.includes(n.id)), () => ''),
        render: () => (
          <ChipWrap>
            {x.nutrients.map((n) => (
              <Chip key={n.id} label={n.label} active={p.picked.includes(n.id)} accessibilityState={{ selected: p.picked.includes(n.id) }} onPress={() => p.onPick(n.id)} />
            ))}
          </ChipWrap>
        ),
      }))}
    />
  );
}

function Under({ note, children }: { note: string; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.sm }}>
      {children}
      {note ? <Label style={{ paddingHorizontal: t.space.md }}>{note}</Label> : null}
    </View>
  );
}

/** A group's amounts, a tight line each: its name, how much, and its share of the reference in a column of its own. */
function Amounts({ rows }: { rows: { n: Nutrient; amount: string; share: string | null; says: string; strong: boolean; over: boolean }[] }) {
  const t = useTheme();
  const shares = rows.some((r) => r.share);
  return (
    <View style={{ paddingHorizontal: t.space.md, paddingBottom: t.space.sm }}>
      {rows.map(({ n, amount, share, says, strong, over }) => (
        <View key={n.id} accessible accessibilityLabel={says} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm, minHeight: t.size.readRow }}>
          <Body weight={strong ? '700' : '400'} style={{ flex: 1 }}>{n.label}</Body>
          <Body tone={amount === '–' ? 'muted' : 'ink'}>{amount}</Body>
          {shares ? <Label tone={over ? 'accent' : 'muted'} style={{ minWidth: t.size.readShare, textAlign: 'right' }}>{share ?? ''}</Label> : null}
        </View>
      ))}
    </View>
  );
}

/** Nutrients to type, two beside each other: a food's groups and a quick add. A cell left empty stays unknown, never zero. */
export function NutrientCells({ of, group, hidden, values, units, onChange, error, lit }: { of: readonly Nutrient[]; group: string; hidden?: boolean; values: NutrientValues; units: DietUnits; onChange: (values: NutrientValues) => void; error?: { id: NutrientId; text: string } | null; /** Whose names are lit: to be checked. */ lit?: ReadonlySet<string> }) {
  const t = useTheme();
  const grouped = usePlace() !== 'none';
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: t.space.md, ...(grouped ? { paddingHorizontal: t.space.md, paddingBottom: t.space.md } : null) }}>
      {of.map(({ id, label, unit }) => (
        <View key={id} style={{ flexBasis: t.size.columns.two, flexGrow: 1 }}>
          <CellField stack label={`${label} (${unit === 'J' ? UNITS[units.energy].symbol : unit === 'ug' ? 'µg' : unit})`} active={lit?.has(id)} error={error?.id === id ? error.text : null}>
            <NumberCell si={values[id]} unit={unit === 'J' ? units.energy : null} fraction={unit !== 'J'} locked={false} label={label} group={group} order={ORDER.get(id)!} hidden={hidden} onCommit={(si) => onChange({ ...values, [id]: si ?? undefined })} />
          </CellField>
        </View>
      ))}
    </View>
  );
}

/** What a quick add takes (D-1: "calories, macros and alcohol with a label"). */
const QUICK = orderNutrients(['energy_j', 'protein_g', 'carbohydrate_g', 'fat_g', 'alcohol_g']);

/** A quick add's values, the same cells when it is added and when it is changed later. */
export const QuickValues = (p: { values: NutrientValues; units: DietUnits; group: string; onChange: (values: NutrientValues) => void }) => <NutrientCells of={QUICK} {...p} />;

/** Energy, protein, carbohydrate and fat of an amount in a strip; a value the food doesn't list shows a dash. */
export function MacroStrip({ of, units, hide }: { of: Partial<Record<NutrientId, number | null>> | null; units: DietUnits; hide: boolean }) {
  const g = (x: number | null | undefined) => (x == null ? '–' : grams(x));
  return (
    <StatStrip
      stats={[
        { label: 'Energy', value: of?.energy_j == null ? '–' : energyText(of.energy_j, units.energy, hide) },
        { label: 'Protein', value: g(of?.protein_g) },
        { label: 'Carbs', value: g(of?.carbohydrate_g) },
        { label: 'Fat', value: g(of?.fat_g) },
      ]}
    />
  );
}
