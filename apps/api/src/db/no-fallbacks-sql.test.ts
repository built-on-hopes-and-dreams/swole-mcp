// The two data migrations of ADR 0031 (no fallbacks) on a throwaway Postgres with every migration
// before them: custom unit preferences get every quantity, and units saved for columns an exercise
// no longer has are removed. Skips without Postgres binaries (pg-harness.ts).
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { QUANTITY_IDS } from '@swole/shared';
import { PG_BIN, startPg, type Pg } from './pg-harness.ts';

const dir = join(import.meta.dirname, '../../../../supabase/migrations');
const CUSTOM_UNITS = '20261217120000_custom_units_complete.sql';
const PREF_UNITS = '20261217120100_prefs_drop_units_of_removed_columns.sql';
const read = (f: string) => readFileSync(join(dir, f), 'utf8');
const earlier = readdirSync(dir)
  .filter((f) => f.endsWith('.sql') && f < CUSTOM_UNITS)
  .sort();

const A = '00000000-0000-4000-8000-00000000000a';
const OWN = '44444444-4444-4444-8444-444444444444';

describe('ADR 0031 data migrations', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let pg: Pg;
  before(async () => {
    pg = await startPg();
    for (const f of earlier) pg.sql(read(f));
    pg.sql(`insert into auth.users (id) values ('${A}');`);
    pg.sql(`update public.profiles set units = '{"system":"custom","custom":{"load":"lb"}}' where id = '${A}';`);
    pg.sql(`insert into public.exercises (id, owner_id, doc) values ('${OWN}', '${A}', '{"id":"${OWN}","metrics":["distance","duration"]}');`);
    pg.sql(`insert into public.exercise_prefs (user_id, exercise_id, doc, updated_at)
            values ('${A}', '${OWN}', '{"exerciseId":"${OWN}","units":{"load":"lb","distance":"mi"}}', now());`);
    pg.sql(read(CUSTOM_UNITS));
    pg.sql(read(PREF_UNITS));
  });
  after(() => pg?.stop());

  test('a custom unit preference names every quantity and keeps the user’s own picks', () => {
    const custom = JSON.parse(pg.sql(`select units -> 'custom' from public.profiles where id = '${A}';`)) as Record<string, string>;
    assert.deepEqual(Object.keys(custom).sort(), [...QUANTITY_IDS].sort());
    assert.equal(custom.load, 'lb');
    assert.equal(custom.distance, 'km');
  });

  test('a unit saved for a column the exercise no longer has is removed', () => {
    const units = JSON.parse(pg.sql(`select doc -> 'units' from public.exercise_prefs where exercise_id = '${OWN}';`));
    assert.deepEqual(units, { distance: 'mi' });
  });
});
