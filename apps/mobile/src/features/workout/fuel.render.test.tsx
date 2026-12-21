/// <reference types="node" />
// "Fuel and rest" beside a workout, from get_workout_fuel on the phone's engine: the night before,
// food in the 4 h before and (once ended) 2 h after with "at least" where an entry had no value, the
// body weight the workout uses; hide numbers drops energy and weight; a running workout says the
// after window comes later; an empty day says so.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { resolveUnits, type CommandOutput } from '@swole/shared';
import { scope } from '../../../test/stubs/user-scope';
import { lifestyleEngine } from '../../../test/lifestyle-kit';
import { createLiveMarks } from '../../data/marks';
import type { DietUnits } from '../diet/format';
import { FuelAndRest } from './FuelAndRest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = new Date('2026-12-20T16:00:00.000Z');
const units = resolveUnits({ system: 'metric', custom: {} });
const diet: DietUnits = { energy: 'kcal', food: 'g', fluid: 'ml', bodyMass: 'kg' };
const text = (r: ReactTestRenderer) => JSON.stringify(r.toJSON());
const START = '2026-12-20T18:00:00.000+05:30';
const END = '2026-12-20T19:00:00.000+05:30';

const render = async (t: TestContext, el: React.ReactElement) => {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(el);
  });
  t.after(() => act(async () => r.unmount()));
  return r;
};

async function aDay() {
  const { engine } = lifestyleEngine({ now: () => NOW });
  await engine.run('log_sleep', { startAt: '2026-12-19T23:30:00.000+05:30', endAt: '2026-12-20T06:40:00.000+05:30' });
  await engine.run('log_weight', { massKg: 80, at: '2026-12-20T07:00:00.000+05:30', method: 'manual', note: '' });
  await engine.run('log_food', { at: '2026-12-20T15:30:00.000+05:30', items: [{ quick: { label: 'Rice and dal', values: { energy_j: 2_092_000, protein_g: 20, carbohydrate_g: 80 } } }, { quick: { label: 'Chai', values: { energy_j: 418_400 } } }] });
  await engine.run('log_food', { at: '2026-12-20T20:00:00.000+05:30', items: [{ quick: { label: 'Shake', values: { energy_j: 836_800, protein_g: 30, carbohydrate_g: 5 } } }] });
  scope.engine = engine;
  scope.marks = createLiveMarks({ versionOf: () => null });
  const fuel = async (endedAt: string | null) => (await engine.query('get_workout_fuel', { startedAt: START, endedAt })).output as CommandOutput<'get_workout_fuel'>;
  return { engine, fuel };
}

test('a finished workout: the night, food before with "at least", food after, the body weight', async (t) => {
  const { fuel } = await aDay();
  const s = text(await render(t, <FuelAndRest fuel={await fuel(END)} units={units} diet={diet} hide={false} running={false} />));
  assert.match(s, /Fuel and rest/);
  assert.match(s, /7 h 10 min/);
  assert.match(s, /80 kg/);
  assert.match(s, /4 h before the start: 600 kcal · at least 20 g protein · at least 80 g carbs/);
  assert.match(s, /2 h after the end: 200 kcal · 30 g protein · 5 g carbs/);
});

test('hide numbers drops energy and body weight; protein stays', async (t) => {
  const { fuel } = await aDay();
  const s = text(await render(t, <FuelAndRest fuel={await fuel(END)} units={units} diet={diet} hide running={false} />));
  assert.doesNotMatch(s, /kcal/);
  assert.doesNotMatch(s, /80 kg/);
  assert.match(s, /30 g protein/);
});

test('a running workout says the after window comes later; a day with nothing says so', async (t) => {
  const { fuel, engine } = await aDay();
  let s = text(await render(t, <FuelAndRest fuel={await fuel(null)} units={units} diet={diet} hide={false} running />));
  assert.match(s, /Shows the 2 h after you finish/);
  const empty = (await engine.query('get_workout_fuel', { startedAt: '2026-12-10T18:00:00.000+05:30', endedAt: null })).output as CommandOutput<'get_workout_fuel'>;
  s = text(await render(t, <FuelAndRest fuel={empty} units={units} diet={diet} hide={false} running />));
  assert.match(s, /No sleep recorded/);
  assert.match(s, /Nothing logged/);
});
