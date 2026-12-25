// Weight, height and tape move into one table (20261225100000_body_measurements.sql, ADR 0073): with people's
// readings in the old ones, every value is still there afterwards, under the same id, day and version; what was
// tracked and chosen stays; and a change from before the move can still be listed and undone.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { AGENT_SCOPES, CONSENT_NOTICES, commandByName } from '@swole/shared';
import { runCommand, type Principal } from '../commands/runner.js';
import { PG_BIN, schemaFiles, startPg } from './pg-harness.js';
import { manualSource, q, signUp, u } from './sql-fixtures.js';
import { startKit, type Kit } from './test-kit.js';

const MOVE = '20261225100000';
const A = u(0xa1);
const B = u(0xb1);
const W = [u(11), u(12), u(13)] as const;
const TAPE = [u(21), u(22)] as const;

describe('the move to one measurements table, with rows in the old ones', { skip: PG_BIN ? false : 'no Postgres binaries' }, () => {
  let kit: Kit;
  const deleted = randomUUID();
  const undoable = randomUUID();
  const one = (text: string) => kit.pg.sql(text);

  before(async () => {
    const pg = await startPg({ schema: false });
    const files = schemaFiles();
    const old = files.filter((f) => f.includes('/migrations/') && basename(f) < MOVE);
    for (const f of old) pg.sql(readFileSync(f, 'utf8'));
    // The lookups these rows name, as the seed of that time wrote them.
    pg.sql(`
      insert into app.quantities (id, si) values ('body_mass', 'kg'), ('stature', 'm'), ('body_length', 'm') on conflict do nothing;
      insert into app.units (quantity_id, id) values ('body_mass', 'lb'), ('stature', 'cm'), ('stature', 'ft_in'), ('body_length', 'cm') on conflict do nothing;
      insert into app.measurement_sites (id, sided, posed, position) values ('neck', false, false, 0), ('upper_arm', true, true, 3) on conflict do nothing;`);
    pg.sql(signUp(A, B));
    pg.sql(`set swole.purging = 'on';
      update app.profiles set username = 'anna', display_name = 'Anna', birth_date = '1990-05-01', sex = 'female', stature_m = 1.6764, unit_system = 'custom', onboarded_at = '2026-12-01T09:30:00Z', version = 7 where owner_id = ${q(A)};
      insert into app.unit_preferences (owner_id, quantity_id, unit_id) values (${q(A)}, 'stature', 'ft_in'), (${q(A)}, 'body_length', 'cm'), (${q(A)}, 'body_mass', 'lb');
      insert into app.tracked_sites (owner_id, site_id, side, pose, position) values (${q(A)}, 'upper_arm', 'left', 'flexed', 0), (${q(A)}, 'neck', 'none', 'none', 1);
      reset swole.purging;`);
    // As commands wrote them: logged, so the change log has their images.
    const actor = { owner: A, kind: 'app' as const };
    pg.api({ ...actor, changeSet: randomUUID() }, `
      insert into app.weigh_ins (owner_id, id, at, utc_offset_min, mass_kg, method, source_id, external_id, note) values
        (${q(A)}, ${q(W[0])}, '2026-12-01T09:00:00Z', 330, 70.306817, 'scale', ${manualSource(A)}, 'hc-1', 'first'),
        (${q(A)}, ${q(W[1])}, '2026-12-02T20:00:00Z', 330, 69.5, 'manual', ${manualSource(A)}, null, ''),
        (${q(A)}, ${q(W[2])}, '2026-12-03T09:00:00Z', 330, 69, 'manual', ${manualSource(A)}, null, '');
      insert into app.circumference_readings (owner_id, id, at, utc_offset_min, site_id, side, pose, length_m, source_id, note) values
        (${q(A)}, ${q(TAPE[0])}, '2026-12-02T09:00:00Z', 330, 'upper_arm', 'left', 'flexed', 0.31, ${manualSource(A)}, 'cold'),
        (${q(A)}, ${q(TAPE[1])}, '2026-12-02T09:00:00Z', 330, 'neck', 'none', 'none', 0.33, ${manualSource(A)}, '');`);
    pg.api({ ...actor, changeSet: deleted }, `delete from app.weigh_ins where owner_id = ${q(A)} and id = ${q(W[2])};`);
    pg.api({ ...actor, changeSet: undoable }, `update app.circumference_readings set length_m = 0.35 where owner_id = ${q(A)} and id = ${q(TAPE[1])};`);
    pg.api({ ...actor, changeSet: randomUUID() }, `
      insert into app.workouts (owner_id, id, name, started_at, utc_offset_min, ended_at, updated_at, body_mass_kg, body_mass_weigh_in_id)
        values (${q(A)}, ${q(u(31))}, 'Push', '2026-12-02T21:00:00Z', 330, '2026-12-02T22:00:00Z', now(), 69.5, ${q(W[1])});`);
    for (const f of files.filter((f) => !old.includes(f))) pg.sql(readFileSync(f, 'utf8'));
    kit = await startKit([], pg);
  });
  after(async () => {
    await kit?.stop();
  });

  test('every reading is kept: value, time, local day, side, pose, note, source id and version', () => {
    const rows = one(`select string_agg(concat_ws('|', id, kind_id, side, pose, value, to_char(at at time zone 'UTC', 'MM-DD HH24:MI'), day, method, external_id, note), E'\\n' order by kind_id desc, at) from app.body_measurements where owner_id = ${q(A)} and kind_id <> 'height';`).split('\n');
    assert.deepEqual(rows, [
      `${W[0]}|weight|none|none|70.306817|12-01 09:00|2026-12-01|scale|hc-1|first`,
      `${W[1]}|weight|none|none|69.5|12-02 20:00|2026-12-03|manual||`.replace('manual||', 'manual|'),
      `${TAPE[0]}|upper_arm|left|flexed|0.31|12-02 09:00|2026-12-02|manual|cold`,
      `${TAPE[1]}|neck|none|none|0.35|12-02 09:00|2026-12-02|manual|`,
    ]);
    assert.equal(one(`select count(*) from app.body_measurements where version = 0 and kind_id <> 'height';`), '0', 'each keeps its version');
    assert.equal(one(`select body_mass_weigh_in_id from app.workouts where id = ${q(u(31))};`), W[1], 'a workout still names the weigh-in it took');
  });

  test('the profile’s height is one reading, from when onboarding ended; an account without one gets none', () => {
    assert.equal(one(`select concat_ws('|', value, to_char(at at time zone 'UTC', 'YYYY-MM-DD HH24:MI'), utc_offset_min) from app.body_measurements where owner_id = ${q(A)} and kind_id = 'height';`), '1.6764|2026-12-01 09:30|330');
    assert.equal(one(`select count(*) from app.body_measurements where owner_id = ${q(B)};`), '0');
  });

  test('what is tracked keeps its order, and units keep every choice but the height’s own', () => {
    assert.equal(one(`select string_agg(concat_ws('|', kind_id, side, pose), ',' order by position) from app.tracked_measurements where owner_id = ${q(A)};`), 'upper_arm|left|flexed,neck|none|none');
    assert.equal(one(`select string_agg(quantity_id || ':' || unit_id, ',' order by quantity_id) from app.unit_preferences where owner_id = ${q(A)};`), 'body_length:cm,body_mass:lb');
    assert.equal(one(`select count(*) from app.quantities where id = 'stature';`), '0');
  });

  test('the old tables are set aside with every row, out of reach of the app, and none of their triggers runs', () => {
    const count = (table: string) => one(`select count(*) from old_measurements.${table};`);
    assert.deepEqual(['weigh_ins', 'circumference_readings', 'tracked_sites', 'measurement_sites', 'profile_stature', 'stature_unit'].map(count), ['2', '2', '2', '2', '1', '1']);
    assert.equal(one(`select count(*) from old_measurements.change_rows where tbl = 'weigh_ins' and before ->> 'mass_kg' = '69';`), '1', 'the log of them as it was');
    for (const role of ['anon', 'authenticated', 'service_role', 'swole_api']) assert.equal(one(`select has_schema_privilege('${role}', 'old_measurements', 'usage');`), 'f', role);
    assert.equal(one(`select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid where c.relnamespace = 'old_measurements'::regnamespace and not t.tgisinternal and t.tgenabled <> 'D';`), '0');
  });

  test('changes from before the move are undone after it: a deleted weigh-in returns, a changed tape reading goes back', async () => {
    kit.pg.sql(`set swole.purging = 'on';
      insert into app.consents (owner_id, id, purpose, notice_version, granted_at) values (${q(A)}, gen_random_uuid(), 'health_data', ${q(CONSENT_NOTICES.health_data.version)}, now());
      reset swole.purging;`);
    const agent: Principal = { userId: A, kind: 'agent', clientId: 'claude', name: 'Claude', scopes: AGENT_SCOPES };
    const run = async (name: string, input: Record<string, unknown>) => {
      const r = await runCommand(kit.db, commandByName(name)!, agent, input, { report: (e) => console.error(e) });
      assert.ok(r.ok, JSON.stringify(!r.ok && r.body));
      return r.output;
    };
    await run('undo_change', { changeId: deleted, idempotencyKey: randomUUID() });
    assert.equal(one(`select kind_id || ' ' || value from app.body_measurements where id = ${q(W[2])};`), 'weight 69');
    await run('undo_change', { changeId: undoable, idempotencyKey: randomUUID() });
    assert.equal(one(`select kind_id || ' ' || value from app.body_measurements where id = ${q(TAPE[1])};`), 'neck 0.33');
    const me = (await run('get_profile', {})) as { bodyMassKg: number; statureM: number };
    assert.deepEqual([me.bodyMassKg, me.statureM], [69, 1.6764]);
    await run('list_changes', {});
  });

  test("deleting an account, as the API does it, takes its rows set aside along", () => {
    one(`begin; set local role swole_api; select sync.begin(${q(A)}, 'app', '00000000-0000-4000-8000-0000000000c1', 'app', null, null, null); select app.delete_account(); commit;`);
    one(`delete from auth.users where id = ${q(A)};`);
    for (const table of ['weigh_ins', 'circumference_readings', 'tracked_sites', 'profile_stature', 'stature_unit', 'change_rows']) assert.equal(one(`select count(*) from old_measurements.${table};`), '0', table);
  });
});
