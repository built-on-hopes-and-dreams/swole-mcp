// What the import makes, saved in Swole's real database (the harness Postgres, as the API's role) and read back the same:
// the tables' own checks, links and triggers all take it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { AGGREGATES, commandUuid, defaultMealSlots, derivedUuid, exerciseFromCatalogSource, type AggregateName, type CatalogSourceRow } from '@swole/shared';
import { PG_BIN } from '../db/pg-harness.js';
import { PgTx } from '../db/pg-tx.js';
import { startKit, type Kit } from '../db/test-kit.js';
import { appActor, readUnit, writeUnit } from '../db/unit.js';
import { flush } from '../db/writer.js';
import { plainName, type Setting } from './common.js';
import { convert, type Converted } from './convert.js';
import { accountFrom } from './sample-account.js';
import { NOW, randomFrom } from './sample.js';

const OWNER = '00000000-0000-4000-8000-0000000000a1';
const SOURCE = derivedUuid(OWNER, 'source', 'swolegpt');
const now = new Date(NOW).toISOString();
const list = new Map((JSON.parse(readFileSync(new URL('../../../../data/exercises/exercises.json', import.meta.url), 'utf8')) as { exercises: CatalogSourceRow[] }).exercises.map((x) => [x.id, exerciseFromCatalogSource(x)]));
const slots = defaultMealSlots(OWNER);
const meal = (name: string) => slots.find((s) => s.name.toLowerCase() === name)!;
const setting: Setting = {
  owner: OWNER,
  timeZone: 'Asia/Kolkata',
  now: NOW,
  exercise: (id) => list.get(id) ?? null,
  exercisesNamed: (n) => [...list.values()].filter((e) => [e.name, ...e.aliases].some((x) => plainName(x) === n)).map((e) => e.id),
  food: () => null,
  meals: { breakfast: meal('breakfast'), lunch: meal('lunch'), dinner: meal('dinner'), snacks: meal('snacks') },
  weightSource: SOURCE,
  templateNames: [],
};
/** In the order the links need. */
const LISTS = [
  ['exercises', 'exercise'],
  ['templates', 'template'],
  ['routines', 'routine'],
  ['weights', 'body_measurement'],
  ['workouts', 'workout'],
  ['foods', 'food'],
  ['entries', 'food_entry'],
] as const satisfies readonly (readonly [keyof Converted, AggregateName])[];

let kit: Kit;
before(async () => {
  if (PG_BIN) kit = await startKit([OWNER]);
});
after(() => kit?.stop());

test('40 made-up accounts are saved whole and read back the same', { skip: PG_BIN ? false : 'no Postgres here' }, async () => {
  const actor = appActor(OWNER);
  const app = { kind: 'app', id: OWNER, name: 'app' } as const;
  const write = (n: number, fn: (tx: PgTx) => Promise<void>) => {
    const change = commandUuid(OWNER, n);
    return writeUnit(kit.db, actor, change, async (sql) => {
      await sql`insert into sync.change_sets (owner_id, id, status, actor_kind, actor_id, actor_name, client_mutation_id, command, input, read_class, issued_at)
        values (${OWNER}, ${change}, 'committed', 'app', ${OWNER}, 'app', ${n}, 'import', '{}', 'health', ${now})`;
      const tx = new PgTx(sql, OWNER, now, change, app as never);
      await fn(tx);
      await flush(sql, tx);
    });
  };
  await write(1, async (tx) => {
    for (const s of slots) await tx.put('meal_slot', null, s);
    tx.insert('data_sources', { owner_id: OWNER, id: SOURCE, kind: 'cloud', package_name: 'swolegpt', label: 'SwoleGPT' });
  });
  let saved = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const c = convert({ ...accountFrom(randomFrom(seed)), account: `old-${seed}` }, setting);
    assert.ok(c.ok);
    await write(seed + 1, async (tx) => {
      for (const [k, aggregate] of LISTS) for (const x of c.made[k]) await tx.put(aggregate, null, x as never);
    });
    await readUnit(kit.db, actor, async (sql) => {
      const tx = new PgTx(sql, OWNER, now, commandUuid(OWNER, 0), app as never);
      for (const [k, aggregate] of LISTS)
        for (const x of c.made[k]) {
          const back: unknown = await tx.aggregate(aggregate, { id: x.id });
          // As its own rows read back: what a table keeps no order of (other names, muscles) comes in the app's order.
          assert.deepEqual(back, AGGREGATES[aggregate].fromRows(AGGREGATES[aggregate].toRows(OWNER, x as never, {})), `account ${seed}: ${aggregate}`);
          saved++;
        }
    });
  }
  assert.ok(saved > 400, `only ${saved} things were saved`);
});
