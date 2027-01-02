// Describe (ADR 0121): what a sentence says was eaten, and how much that is, on the real food pack.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { MEASURE_ML, digitsIn } from '@swole/shared';
import { MEASURE_SIZES } from '../../../../../data/foods/measures';
import { lifestyleEngine } from '../../../test/lifestyle-kit';
import { answersOf, judge, type Meal } from './describe-check';
import { describeReader, draftAmount, draftItem, draftsFor, readyDrafts } from './describe';
import { foodBriefs, supplements } from './lists';
import { amountOf, portionKey, portionsOf, servings, usualPortion } from './servings';

const DAY = '2027-01-02';
const { engine } = lifestyleEngine({ now: () => new Date(`${DAY}T08:00:00Z`) });
const one = (id: string) => foodBriefs(engine.sql, engine.owner, [id])[0]!;
const kcal = (text: string) => draftsFor(engine, text, DAY).map((d) => { const f = d.matches[d.pick!]!; return [f.name, Math.round((f.energyJ! / f.basisAmount) * draftAmount(d) / 4184)] as const; });

test('a roti is a roti, however it is said', () => {
  for (const [text, n] of [['roti', 1], ['1 roti', 1], ['1 medium roti', 1], ['2 rotis', 2], ['do roti', 2], ['3 roti', 3]] as const) {
    const got = kcal(text);
    assert.equal(got.length, 1, `${text}: ${JSON.stringify(got)}`);
    assert.match(got[0]![0], /roti|chapati/i, text);
    assert.ok(Math.abs(got[0]![1] - 121 * n) <= 15 * n, `${text}: ${got[0]![1]} kcal`);
  }
});

test('an amount nobody said is the usual one and says so; one that was said does not', () => {
  const from = (q: string) => draftsFor(engine, q, DAY).map((d) => d.from);
  assert.deepEqual(from('roti'), ['usual']);
  assert.deepEqual(from('2 roti'), ['said']);
  assert.deepEqual(from('150 g paneer'), ['said']);
  assert.equal(draftAmount(draftsFor(engine, '150 g paneer', DAY)[0]!), 150);
});

test('a draft stays as it was set while the sentence goes on', () => {
  const first = draftsFor(engine, '2 roti, ', DAY).map((d) => ({ ...d, quantity: 5 }));
  const next = draftsFor(engine, '2 roti, 1 katori dal', DAY, first);
  assert.deepEqual([next.length, next[0]!.quantity], [2, 5]);
  const twice = draftsFor(engine, 'chai, 2 roti, chai', DAY);
  assert.equal(new Set(twice.map((d) => d.key)).size, 3);
});

test('measures: the one a food lists, else what a katori of it weighs, else the usual one, marked', () => {
  const dal = one('f-in-dal-tadka');
  const of = (unit: string | null, amount: number | null = 1, size: 'small' | 'large' | null = null) => { const a = amountOf(dal, { amount, unit, size }); return [draftAmount(a), a.from]; };
  assert.deepEqual(of('katori'), [150, 'said']);
  assert.deepEqual(of('bowl', 2), [500, 'said']);
  assert.deepEqual(of('ml', 200), [200, 'said']);
  assert.deepEqual(of('kg', 0.5), [500, 'said']);
  assert.deepEqual(of('scoop'), [150, 'usual']);
  assert.ok((of(null, 1, 'small')[0] as number) < 150);
  const egg = one('f-usda-sr-171287');
  assert.equal(usualPortion(egg)!.basisAmount, 50, 'one egg, not "Cup (4.86 large eggs)"');
  assert.equal(draftAmount(amountOf(egg, { amount: 3, unit: null, size: null })), 150);
});

test('numbers as people write them', () => {
  const grams = (q: string) => draftsFor(engine, q, DAY).map((d) => [draftAmount(d), d.from]);
  const said = (q: string) => describeReader()(q)[0]!.amount;
  for (const [q, n] of [['1,000 ml milk', 1000], ['1,5 kg chicken', 1.5], ['2½ roti', 2.5], ['½ katori dal', 0.5], ['1 1/2 cup rice', 1.5], ['२ roti', 2]] as const) assert.equal(said(q), n, q);
  assert.deepEqual(grams('200 rice'), [[200, 'check']], 'grams, never 200 cups');
  assert.equal(draftsFor(engine, 'g paneer', DAY)[0]?.from ?? 'usual', 'usual');
});

test('two curries are two katoris, ten almonds are ten', () => {
  const g = (q: string) => draftAmount(draftsFor(engine, q, DAY)[0]!);
  assert.ok(g('1 chicken curry') >= 120 && g('2 chicken curry') >= 240, `${g('1 chicken curry')} ${g('2 chicken curry')}`);
  assert.ok(g('10 almonds') > 8 && g('10 almonds') < 20, String(g('10 almonds')));
});

test('what the user set comes back with the words it was set on', () => {
  const mine = { ...draftsFor(engine, '2 roti', DAY)[0]!, quantity: 5 };
  assert.deepEqual(draftsFor(engine, '2 roti, 1 kat', DAY, [mine]).filter((d) => d.key === mine.key).map((d) => d.quantity), draftsFor(engine, '2 roti, 1 kat', DAY).some((d) => d.key === mine.key) ? [5] : []);
  assert.equal(draftsFor(engine, '2 roti, 1 katori dal', DAY, [mine]).find((d) => d.key === mine.key)!.quantity, 5);
});

test('a food counted in units takes the number said, and two portions of one name are both there', () => {
  const unit = { id: 'own', basisAmount: 1, basisUnit: 'unit' as const, portions: [] };
  assert.deepEqual(amountOf(unit, { amount: 2, unit: null, size: null }), { portion: null, quantity: 2, from: 'said' });
  const two = { id: 'own', basisAmount: 100, basisUnit: 'g' as const, portions: [{ id: 'a', label: 'Slice', basisAmount: 30, measureId: null }, { id: 'b', label: 'slice', basisAmount: 60, measureId: null }] };
  assert.equal(portionsOf(two).length, 2);
});

test('more than it reads at once is read in parts', () => {
  const foods = Array.from({ length: 40 }, () => 'roti').join(', ');
  assert.equal(describeReader()(foods).length, 40);
});

test('grams said of a food counted in units wait for the user', () => {
  const tablet = supplements(engine.sql, engine.owner).find((f) => f.basisUnit === 'unit')!;
  const a = amountOf(tablet, { amount: 150, unit: 'g', size: null });
  assert.equal(a.from, 'check');
  assert.ok(draftAmount(a) <= tablet.basisAmount, 'never 150 of them');
  const d = draftsFor(engine, 'roti', DAY)[0]!;
  assert.equal(readyDrafts([d, { ...d, key: 'x', from: 'check' }]).length, 1);
});

test('what is logged: a portion the food lists by its id, any other as an amount', () => {
  const d = draftsFor(engine, '2 roti', DAY)[0]!;
  assert.ok('portionId' in draftItem(d));
  assert.deepEqual(draftItem({ ...d, portion: { id: null, label: 'Large roti', basisAmount: 55 }, quantity: 2 }), { foodId: d.matches[0]!.id, amount: 110 });
});

test('every judged serving is a food of the pack, in order of size, and the measures hold what their table says', () => {
  const all = Object.entries(servings());
  const foods = new Map(foodBriefs(engine.sql, engine.owner, all.map(([id]) => id)).map((f) => [f.id, f]));
  for (const [id, [noun, grams, small, large, , , listed]] of all) {
    const f = foods.get(id);
    assert.ok(f, id);
    assert.ok(noun && small > 0 && small <= grams && grams <= large, `${id} ${noun} ${small} ${grams} ${large}`);
    if (listed !== undefined) assert.ok(Math.abs(f.portions[listed]!.basisAmount - grams) < 0.01, `${id}: its listed portion changed`);
    const labels = portionsOf(f).map(portionKey);
    assert.equal(new Set(labels).size, labels.length, id);
  }
  for (const [id, { ml }] of Object.entries(MEASURE_SIZES)) if (ml) assert.equal(MEASURE_ML[id as keyof typeof MEASURE_ML], ml, id);
});

test('digits are counted, not read', () => {
  const t: [string, number | null][] = [['1 / 2', 0.5], ['1 1 / 2', 1.5], ['2 - 3', 2.5], ['2.5', 2.5], ['x 3', 3], ['do', null]];
  for (const [q, n] of t) assert.equal(digitsIn(q.split(' ')), n, q);
  assert.deepEqual(describeReader()(''), []);
});

for (const [file, least] of [['test', 0.8], ['test-2', 0.68]] as const) test(`sentences nobody trained on: the right foods in the right amounts (${file})`, () => {
  const meals = JSON.parse(readFileSync(join(import.meta.dirname, `../../../../../data/search/describe/${file}.json`), 'utf8')) as Meal[];
  const families = new Map(engine.sql.getAllSync<{ id: string; family: string }>('SELECT id, coalesce(family_id, id) AS family FROM cat.foods').map((f) => [f.id, f.family]));
  const same = (a: string, b: string) => a === b || (families.has(a) && families.get(a) === families.get(b));
  const kinds: Record<string, [foods: number, amounts: number, of: number]> = {};
  let [items, found, grams] = [0, 0, 0];
  for (const m of meals) {
    const got = answersOf(engine, m.text, DAY);
    const j = judge(m, got, same);
    const k = (kinds[m.kind] ??= [0, 0, 0]);
    k[0] += Number(j.foods);
    k[1] += Number(j.amounts);
    k[2]++;
    items += m.items.length;
    found += j.found;
    grams += j.grams;
    if (process.env.SHOW && !j.amounts) console.log(`${m.kind}: ${m.text}\n   got ${got.map((g) => `${g.d.said.food} [${g.d.said.amount ?? ''} ${g.d.said.size ?? ''} ${g.d.said.unit ?? ''}] = ${g.grams} g ${g.d.pick == null ? 'nothing' : g.d.matches[g.d.pick]!.name}`).join(' | ')}\n   meant ${m.items.map((x) => `${x.food} ${x.grams}`).join(' | ')}`);
  }
  const whole = Object.values(kinds).reduce((a, k) => [a[0] + k[0], a[1] + k[1]] as const, [0, 0] as readonly [number, number]);
  const line = `foods right in ${whole[0]} of ${meals.length} sentences, amounts too in ${whole[1]}; of ${items} foods ${found} found, ${grams} in the right amount ${JSON.stringify(kinds)}`;
  console.log(line);
  assert.ok(whole[1] / meals.length >= least, line);
});
