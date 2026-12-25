import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { DIET, FOOD_SOURCES, HOUSEHOLD_MEASURES, NUTRIENTS, UNITS, foodOwner, recipeValues, type CommandOutput, type Food, type FoodKind, type NutrientId } from '@swole/shared';
import { useLiveDraft } from '../../../../data/hooks';
import { useLiveMarkView } from '../../../../data/useMarks';
import { guarded, undoable } from '../../../../features/diet/actions';
import { takeFoodDraft, type FoodDraft } from '../../../../features/diet/foodDraft';
import { basisAmountText, basisCellUnit, basisToSI, energyText, grams, siToBasis, type DietUnits } from '../../../../features/diet/format';
import { useDietUnits, useFood, useHideNumbers } from '../../../../features/diet/hooks';
import { findFoods } from '../../../../features/diet/search';
import { useFoodMeaning } from '../../../../features/diet/useFoodMeaning';
import { today } from '../../../../features/diet/days';
import { useTheme } from '../../../../theme/ThemeProvider';
import { AgentEditScope, LiveMark } from '../../../../ui/AgentEdit';
import { PrimaryButton } from '../../../../ui/Button';
import { ChangedElsewhere } from '../../../../ui/ChangedElsewhere';
import { Chip } from '../../../../ui/Chip';
import { Collapsible } from '../../../../ui/Collapsible';
import { Field } from '../../../../ui/Field';
import { CELL_H, VALUE_W_WIDE } from '../../../../ui/cellSize';
import { CellField } from '../../../../ui/CellField';
import { IconButton } from '../../../../ui/IconButton';
import { NumberCell } from '../../../../ui/NumberCell';
import { PageHeader } from '../../../../ui/PageHeader';
import { Screen } from '../../../../ui/Screen';
import { SearchField } from '../../../../ui/SearchField';
import { Skeleton } from '../../../../ui/Skeleton';
import { SelectField } from '../../../../ui/SelectField';
import { StatStrip } from '../../../../ui/StatStrip';
import { Body, Kicker, Label } from '../../../../ui/Text';
import { TextButton } from '../../../../ui/TextButton';
import { useDialog } from '../../../../ui/dialog/DialogHost';
import { useUserScope } from '../../../../user/UserScope';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Heading } from '../../../../ui/Section';

/** The nutrients the form shows first (2.10: "macros first, More expands"). */
const FIRST: NutrientId[] = ['energy_j', 'protein_g', 'carbohydrate_g', 'fat_g', 'fibre_g', 'sugars_g', 'saturated_fat_g', 'sodium_mg'];
const NO_MEASURE = 'none';

interface Form {
  kind: FoodKind;
  name: string;
  brand: string;
  barcode: string;
  basisAmount: number;
  basisUnit: 'g' | 'ml' | 'unit';
  values: Partial<Record<NutrientId, number>>;
  portions: { key: string; measureId: string | null; label: string; basisAmount: number }[];
  ingredients: { key: string; foodId: string; amount: number }[];
  cooked: 'yield' | 'servings';
  yieldG: number | null;
  servings: number | null;
}

let keys = 0;
const k = () => `k${++keys}`;

function formOf(f: Food | null, o: { kind?: FoodKind; name?: string; draft?: FoodDraft | null }): Form {
  if (f) {
    const r = f.current;
    return {
      kind: f.kind,
      name: r.name,
      brand: r.brand ?? '',
      barcode: f.barcode ?? '',
      basisAmount: r.basisAmount,
      basisUnit: r.basisUnit,
      values: Object.fromEntries(Object.entries(r.values).filter(([, v]) => v != null)) as Form['values'],
      portions: f.portions.map((p) => ({ key: k(), measureId: p.measureId, label: p.label, basisAmount: p.basisAmount })),
      ingredients: r.ingredients.map((i) => ({ key: k(), foodId: i.foodId, amount: i.amount })),
      cooked: r.servings != null ? 'servings' : 'yield',
      yieldG: r.yieldG,
      servings: r.servings,
    };
  }
  const d = o.draft;
  const kind = o.kind ?? 'food';
  return {
    kind,
    name: d?.name ?? o.name ?? '',
    brand: d?.brand ?? '',
    barcode: d?.barcode ?? '',
    basisAmount: d?.basis.amount ?? (kind === 'supplement' ? DIET.supplementBasisAmount : DIET.foodBasisAmount),
    basisUnit: d?.basis.unit ?? (kind === 'supplement' ? 'unit' : 'g'),
    values: d?.values ?? {},
    portions: (d?.portions ?? []).map((p) => ({ key: k(), ...p })),
    ingredients: [],
    cooked: 'servings',
    yieldG: null,
    servings: kind === 'recipe' ? 1 : null,
  };
}

/**
 * Your own food, supplement or recipe (lifestyle 2.10, D-2, D-4, D-11, D-13): name, brand, barcode,
 * what the values are per, household portions, nutrients (macros first, More for the rest); a recipe's
 * ingredients found by search, its cooked weight or servings, and its values per serving as they add
 * up. Opens empty, as a correction of a catalogue food ("my copy"), or filled from a scan with the
 * values read highlighted. A live editor: an agent's change while it is open reloads or asks.
 */
export default function FoodEditor() {
  const params = useLocalSearchParams<{ id?: string; kind?: FoodKind; name?: string; copyOf?: string; draft?: string }>();
  const t = useTheme();
  const own = useFood(params.id ?? null);
  const copyOf = useFood(params.copyOf ?? null)?.value ?? null;
  if ((params.id && !own) || (params.copyOf && !copyOf))
    return (
      <Screen>
        <PageHeader eyebrow={params.id ? 'Your food' : 'Your copy'} title={params.id ? 'Edit' : 'Correct'} />
        <Skeleton width="100%" height={t.size.skeleton.sheet} />
      </Screen>
    );
  return <Editor key={params.id ?? params.copyOf ?? 'new'} own={own?.value ?? null} version={own ? String(own.root.version) : null} copyOf={copyOf} params={params} />;
}

function Editor({ own, version, copyOf, params }: { own: Food | null; version: string | null; copyOf: Food | null; params: { kind?: FoodKind; name?: string; draft?: string } }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { engine, marks } = useUserScope();
  const dialog = useDialog();
  const units = useDietUnits();
  const hide = useHideNumbers();
  const [draft] = useState(() => (params.draft ? takeFoodDraft() : null));
  const seedOf = () => ({ form: formOf(own ?? copyOf, { kind: params.kind, name: params.name, draft }), version });
  const [seed, setSeed] = useState(seedOf);
  const [form, setForm] = useState<Form>(seed.form);
  const dirty = JSON.stringify(form) !== JSON.stringify(seed.form) || (!own && !!(copyOf || draft));
  const reload = () => {
    const next = seedOf();
    setSeed(next);
    setForm(next.form);
  };
  const live = useLiveDraft(engine, { root: 'foods', key: own ? { id: own.id } : null, base: seed.version, dirty, reload });
  const agent = useLiveMarkView(marks, 'foods', own?.id ?? null, dirty);
  const [more, setMore] = useState(false);
  const [tried, setTried] = useState(false);
  const set = <K extends keyof Form>(key: K, v: Form[K]) => setForm((f) => ({ ...f, [key]: v }));
  const recipe = form.kind === 'recipe';
  const read = new Set(draft?.read ?? []);

  const nameError = !form.name.trim() ? 'Give it a name' : null;
  const energyError = !recipe && form.values.energy_j == null ? 'Energy is needed' : null;
  const barcodeError = form.barcode && !/^[0-9]{8,14}$/.test(form.barcode) ? '8 to 14 digits' : null;
  const recipeError = recipe ? (!form.ingredients.length ? 'Add an ingredient' : form.cooked === 'yield' ? (!form.yieldG ? 'Weigh the cooked pot' : null) : !form.servings ? 'How many servings' : null) : null;
  const errors = [nameError, energyError, barcodeError, recipeError].filter(Boolean);

  const saving = useRef(false);
  const save = async () => {
    setTried(true);
    if (errors.length || saving.current) return;
    saving.current = true;
    try {
      const fields = {
        name: form.name.trim(),
        brand: form.brand.trim() || null,
        barcode: form.barcode || null,
        portions: form.portions.filter((p) => p.label.trim() && p.basisAmount > 0).map((p) => ({ measureId: p.measureId, label: p.label.trim(), basisAmount: p.basisAmount })),
        ...(recipe
          ? { ingredients: form.ingredients.map((i) => ({ foodId: i.foodId, amount: i.amount })), ...(form.cooked === 'yield' ? { yieldG: form.yieldG! } : { servings: form.servings! }) }
          : { basis: { amount: form.basisAmount, unit: form.basisUnit }, values: form.values }),
      };
      if (!own) {
        const source = copyOf ? 'copy' : (draft?.source ?? 'own');
        const r = await guarded(() => engine.run('create_food', { kind: form.kind, ...fields, source, sourceRef: copyOf?.id ?? draft?.sourceRef ?? null }));
        if (!r) return;
        // A scanned food, once checked and saved, goes on to how much was eaten (D-4).
        if (draft) router.replace({ pathname: '/diet/portion', params: { food: (r.output as CommandOutput<'create_food'>).food.id, origin: draft.source === 'off' ? 'barcode' : 'label' } });
        else router.back();
        return;
      }
      const before = own.current.revision;
      const r = await guarded(() => engine.run('update_food', { foodId: own.id, version: seed.version ?? undefined, ...fields }));
      if (!r) return;
      setSeed({ form, version: String(engine.read('foods', { id: own.id }, [], 1)[0]?.version ?? seed.version) });
      const after = (r.output as { revision: number }).revision;
      const older = after !== before ? (engine.sql.getFirstSync<{ n: number }>('SELECT count(*) AS n FROM main.food_entries WHERE owner_id = ? AND food_id = ? AND food_revision <> ?', engine.owner, own.id, after)?.n ?? 0) : 0;
      if (older) {
        const yes = await dialog.confirm({
          title: 'Change past days too?',
          message: `${older} ${older === 1 ? 'entry was' : 'entries were'} logged with the old values. Past days keep them unless you apply the new ones.`,
          confirmLabel: 'Apply to past',
          cancelLabel: 'Keep past days',
        });
        if (yes) await undoable(engine, 'apply_food_to_past', { foodId: own.id }, `Applied ${form.name.trim()} to past entries`);
      }
      router.back();
    } finally {
      saving.current = false;
    }
  };
  const remove = async () => {
    if (!own) return;
    router.back();
    await undoable(engine, 'delete_food', { foodId: own.id }, `Deleted ${own.current.name}`);
  };

  return (
    <AgentEditScope editing={agent.editing} shown={agent.shown} what="food" inset={insets.top} style={{ flex: 1 }}>
      <Screen footer={<PrimaryButton label="Save" onPress={() => void save()} disabled={!dirty} />}>
        <PageHeader
          eyebrow={own ? (recipe ? 'Your recipe' : form.kind === 'supplement' ? 'Your supplement' : 'Your food') : copyOf ? 'Your copy' : 'New'}
          title={own ? 'Edit' : copyOf ? 'Correct' : recipe ? 'Recipe' : form.kind === 'supplement' ? 'Supplement' : 'Food'}
          sub={copyOf ? `A copy of ${copyOf.current.name} that only you see; fix any value.` : draft ? draft.note : 'Only you see it.'}
        />
        <View style={{ gap: t.space.xl }}>
          {live.state.kind === 'changed' || live.state.kind === 'deleted' ? (
            <ChangedElsewhere
              kind={live.state.kind}
              what="food"
              by={agent.latestBy}
              onLoad={() => {
                agent.replay();
                reload();
              }}
              onKeep={live.keep}
              onDiscard={() => router.back()}
            />
          ) : null}
          {!own && !copyOf && !draft ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }} accessibilityLabel="Kind">
              {(['food', 'supplement', 'recipe'] as const).map((x) => (
                <Chip key={x} label={x === 'food' ? 'Food' : x === 'supplement' ? 'Supplement' : 'Recipe'} active={form.kind === x} onPress={() => setForm({ ...formOf(null, { kind: x }), name: form.name })} />
              ))}
            </View>
          ) : null}
          <LiveMark field={{ tbl: 'food_revisions' }} style={{ gap: t.space.md }}>
            <Field label="Name" value={form.name} onChangeText={(v) => set('name', v)} maxLength={120} error={tried ? nameError : null} autoFocus={!form.name} />
            {!recipe ? <Field label="Brand" value={form.brand} onChangeText={(v) => set('brand', v)} maxLength={80} /> : null}
          </LiveMark>
          {!recipe ? <Field label="Barcode" value={form.barcode} onChangeText={(v) => set('barcode', v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={14} error={barcodeError} /> : null}
          {recipe ? <Ingredients form={form} set={set} units={units} hide={hide} tried={tried} error={recipeError} /> : <Values form={form} set={set} units={units} read={read} readFrom={draft?.source === 'off' ? 'from Open Food Facts' : 'read from the label'} more={more} setMore={setMore} tried={tried} energyError={energyError} />}
          <LiveMark field={{ tbl: 'food_portions' }}>
            <Portions form={form} set={set} units={units} />
          </LiveMark>
          {own ? <TextButton label={`Delete this ${recipe ? 'recipe' : form.kind}`} tone="muted" onPress={() => void remove()} /> : null}
          {own ? <Label>{`Source: ${FOOD_SOURCES.find((s) => s.id === own.sourceId)?.attribution ?? 'yours'}`}</Label> : null}
        </View>
      </Screen>
    </AgentEditScope>
  );
}

type SetField = <K extends keyof Form>(key: K, v: Form[K]) => void;

function Values({ form, set, units, read, readFrom, more, setMore, tried, energyError }: { form: Form; set: SetField; units: DietUnits; read: ReadonlySet<string>; readFrom: string; more: boolean; setMore: (v: boolean) => void; tried: boolean; energyError: string | null }) {
  const t = useTheme();
  const cell = (id: NutrientId, order: number) => {
    const def = NUTRIENTS.find((n) => n.id === id)!;
    const unit = def.unit === 'J' ? UNITS[units.energy].symbol : def.unit === 'ug' ? 'µg' : def.unit;
    const highlight = read.has(id);
    return (
      <View key={id} style={{ flexBasis: t.size.columns.two, flexGrow: 1 }}>
        <CellField stack label={`${def.label} (${unit})${highlight ? ` · ${readFrom}, check it` : ''}`} active={highlight} error={id === 'energy_j' && tried ? energyError : null}>
          <NumberCell
            si={form.values[id]}
            unit={def.unit === 'J' ? units.energy : null}
            fraction={def.unit !== 'J'}
            locked={false}
            label={def.label}
            group="food-values"
            order={order}
            onCommit={(si) => set('values', { ...form.values, [id]: si ?? undefined })}
          />
        </CellField>
      </View>
    );
  };
  const rest = NUTRIENTS.map((n) => n.id).filter((id) => !FIRST.includes(id));
  return (
    <View style={{ gap: t.space.md }}>
      <Heading title="Values" about="Leave out what the label doesn't list: missing stays unknown, never zero." />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm, alignItems: 'center' }}>
        <Label>Per</Label>
        {/* A set height: in a row that wraps, a cell that may grow is measured taller than it is. */}
        <View style={{ width: VALUE_W_WIDE, height: CELL_H }}>
          <NumberCell
            si={basisToSI(form.basisAmount, form.basisUnit)}
            unit={basisCellUnit(form.basisUnit, units)}
            fraction={form.basisUnit === 'unit'}
            locked={false}
            label="Per amount"
            onCommit={(si) => si != null && si > 0 && set('basisAmount', siToBasis(si, form.basisUnit))}
          />
        </View>
        {(['g', 'ml', 'unit'] as const).map((u) => (
          <Chip key={u} label={u === 'g' ? (units.food === 'oz' ? 'ounces' : 'grams') : u === 'ml' ? (units.fluid === 'fl_oz' ? 'fluid ounces' : 'millilitres') : 'units'} active={form.basisUnit === u} onPress={() => set('basisUnit', u)} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.md }}>{FIRST.map((id, i) => cell(id, i))}</View>
      <TextButton label={more ? 'Fewer nutrients' : `More nutrients (${rest.length})`} glyph="chevron.down" onPress={() => setMore(!more)} />
      <Collapsible open={more} resize="instant">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.md }}>{rest.map((id, i) => cell(id, FIRST.length + i))}</View>
      </Collapsible>
    </View>
  );
}

function Portions({ form, set, units }: { form: Form; set: SetField; units: DietUnits }) {
  const t = useTheme();
  const update = (key: string, patch: Partial<Form['portions'][number]>) => set('portions', form.portions.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  return (
    <View style={{ gap: t.space.md }}>
      <Kicker>Portions</Kicker>
      <Label>{`Household measures you log it by ("1 katori", "1 roti"), each as an amount of ${form.kind === 'recipe' ? 'the recipe' : basisAmountText(form.basisAmount, form.basisUnit, units).replace(/^[\d.]+ /, '')}.`}</Label>
      {form.portions.map((p) => (
        <View key={p.key} style={{ gap: t.space.sm, paddingBottom: t.space.sm, borderBottomWidth: t.effects.hairline, borderColor: t.colors.line }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.space.sm }}>
            <View style={{ flex: 1 }}>
              <SelectField
                label="Measure"
                value={p.measureId ?? NO_MEASURE}
                options={[{ value: NO_MEASURE, label: 'Other' }, ...HOUSEHOLD_MEASURES.map((m) => ({ value: m.id, label: m.label }))]}
                onChange={(v) => update(p.key, { measureId: v === NO_MEASURE ? null : v, label: v === NO_MEASURE ? p.label : HOUSEHOLD_MEASURES.find((m) => m.id === v)!.label })}
              />
            </View>
            <IconButton glyph="trash" accessibilityLabel={`Remove ${p.label || 'portion'}`} onPress={() => set('portions', form.portions.filter((x) => x.key !== p.key))} />
          </View>
          <Field label="Label" value={p.label} onChangeText={(v) => update(p.key, { label: v })} maxLength={40} />
          <CellField label={form.kind === 'recipe' ? 'Servings or grams it is' : 'How much it is'}>
            <NumberCell
              si={basisToSI(p.basisAmount, form.kind === 'recipe' ? (form.cooked === 'yield' ? 'g' : 'unit') : form.basisUnit)}
              unit={form.kind === 'recipe' ? (form.cooked === 'yield' ? units.food : null) : basisCellUnit(form.basisUnit, units)}
              fraction={form.kind === 'recipe' ? form.cooked !== 'yield' : form.basisUnit === 'unit'}
              locked={false}
              label="Portion amount"
              onCommit={(si) => si != null && si > 0 && update(p.key, { basisAmount: siToBasis(si, form.kind === 'recipe' ? (form.cooked === 'yield' ? 'g' : 'unit') : form.basisUnit) })}
            />
          </CellField>
        </View>
      ))}
      <TextButton label="Add a portion" glyph="plus" onPress={() => set('portions', [...form.portions, { key: k(), measureId: null, label: '', basisAmount: form.kind === 'recipe' ? 1 : form.basisAmount }])} />
    </View>
  );
}

/** A recipe's ingredients by weight, found by search; cooked weight or servings; its values per serving as they add up (D-2). */
function Ingredients({ form, set, units, hide, tried, error }: { form: Form; set: SetField; units: DietUnits; hide: boolean; tried: boolean; error: string | null }) {
  const t = useTheme();
  const { engine } = useUserScope();
  const [q, setQ] = useState('');
  const meaning = useFoodMeaning(q.trim().length >= DIET.pickerMinChars ? q : '');
  const found = useMemo(() => (q.trim().length >= DIET.pickerMinChars ? findFoods(engine, q.trim(), today(), DIET.pickerResults, meaning) : []), [engine, q, meaning]);
  const foods = useMemo(() => new Map(form.ingredients.map((i) => [i.foodId, engine.aggregate('food', { id: i.foodId }, { owner: foodOwner(engine.owner, i.foodId) })?.value ?? null])), [engine, form.ingredients]);
  const preview = useMemo(() => {
    const ings = form.ingredients.flatMap((i) => {
      const f = foods.get(i.foodId);
      return f ? [{ values: f.current.values, basisAmount: f.current.basisAmount, basisUnit: f.current.basisUnit, amount: i.amount }] : [];
    });
    if (!ings.length) return null;
    if (form.cooked === 'yield' ? !form.yieldG : !form.servings) return null;
    return recipeValues(ings, form.cooked === 'yield' ? { yieldG: form.yieldG! } : { servings: form.servings! });
  }, [foods, form.ingredients, form.cooked, form.yieldG, form.servings]);
  const g = (x: number | null | undefined) => (x == null ? '–' : grams(x));
  return (
    <LiveMark field={{ tbl: 'recipe_ingredients' }} style={{ gap: t.space.md }}>
      <Kicker>Ingredients</Kicker>
      {form.ingredients.map((i) => {
        const f = foods.get(i.foodId);
        const unit = f?.current.basisUnit ?? 'g';
        return (
          <View key={i.key} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
            <Body style={{ flex: 1 }} numberOfLines={2}>
              {f?.current.name ?? 'A food that is gone'}
            </Body>
            <View style={{ width: t.size.columns.amount }}>
              <NumberCell
                si={basisToSI(i.amount, unit)}
                unit={basisCellUnit(unit, units)}
                fraction={unit === 'unit'}
                locked={false}
                label={`${f?.current.name ?? 'Ingredient'} amount`}
                group="recipe"
                onCommit={(si) => si != null && si > 0 && set('ingredients', form.ingredients.map((x) => (x.key === i.key ? { ...x, amount: siToBasis(si, unit) } : x)))}
              />
            </View>
            <IconButton glyph="trash" accessibilityLabel={`Remove ${f?.current.name ?? 'ingredient'}`} onPress={() => set('ingredients', form.ingredients.filter((x) => x.key !== i.key))} />
          </View>
        );
      })}
      <SearchField value={q} onChangeText={setQ} placeholder="Add an ingredient: atta, toor dal, ghee…" accessibilityLabel="Search ingredients" />
      {found.map((f) => (
        <TextButton
          key={f.id}
          label={`${f.name}${f.brand ? ` (${f.brand})` : ''}`}
          glyph="plus"
          tone="ink"
          onPress={() => {
            set('ingredients', [...form.ingredients, { key: k(), foodId: f.id, amount: f.portion?.basisAmount ?? f.basisAmount }]);
            setQ('');
          }}
        />
      ))}
      {tried && error ? <Label tone="danger">{error}</Label> : null}
      <Kicker>It makes</Kicker>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
        <Chip label="Servings" active={form.cooked === 'servings'} onPress={() => set('cooked', 'servings')} />
        <Chip label="Cooked weight" active={form.cooked === 'yield'} onPress={() => set('cooked', 'yield')} />
      </View>
      <CellField label={form.cooked === 'yield' ? 'The cooked pot weighs' : 'Servings'}>
        {form.cooked === 'yield' ? (
          <NumberCell key="yield" si={form.yieldG ?? undefined} unit={units.food} locked={false} label="Cooked weight" onCommit={(si) => set('yieldG', si != null && si > 0 ? si : null)} />
        ) : (
          <NumberCell key="servings" si={form.servings ?? undefined} unit={null} fraction locked={false} label="Servings" onCommit={(si) => set('servings', si != null && si > 0 ? si : null)} />
        )}
      </CellField>
      {preview ? (
        <View style={{ gap: t.space.xs }}>
          <Label>{form.cooked === 'yield' ? `Per 100 g cooked` : 'Per serving'}</Label>
          <StatStrip
            stats={[
              { label: 'Energy', value: preview.values.energy_j == null ? '–' : energyText(preview.values.energy_j, units.energy, hide) },
              { label: 'Protein', value: g(preview.values.protein_g) },
              { label: 'Carbs', value: g(preview.values.carbohydrate_g) },
              { label: 'Fat', value: g(preview.values.fat_g) },
            ]}
          />
        </View>
      ) : null}
    </LiveMark>
  );
}

