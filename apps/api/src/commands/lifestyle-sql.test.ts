// Diet, body and sleep commands on the harness Postgres through the server runner: the database's
// triggers and checks (immutable revisions, the guardrail, one main sleep per day and source, import
// keys) agree with the handlers; scopes are enforced; food search; the private photo bucket refuses
// agent tokens. Skips without Postgres binaries.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AGENT_SCOPES, CONSENT_NOTICES, KCAL, commandByName, type AgentScope } from '@swole/shared';
import { PG_BIN } from '../db/pg-harness.js';
import { CATALOGUE, manualSource, q, u } from '../db/sql-fixtures.js';
import { startKit, type Kit } from '../db/test-kit.js';
import { runCommand, runMutation, type Principal } from './runner.js';

const USER = u(0x11);
const CLIENT = u(0xc2);
const DEVICE = u(0xd2);
const agent = (scopes: readonly AgentScope[] = AGENT_SCOPES): Principal => ({ userId: USER, kind: 'agent', clientId: 'claude', name: 'Claude', scopes });

describe('lifestyle commands on Postgres', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let kit: Kit;
  const call = async (name: string, input: Record<string, unknown>, who: Principal = agent()) => {
    const def = commandByName(name)!;
    const keyed = who.kind === 'agent' && !def.annotations.readOnlyHint && !('idempotencyKey' in input) ? { ...input, idempotencyKey: randomUUID() } : input;
    return runCommand(kit.db, def, who, keyed, { report: (e) => console.error(e) });
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ok = async (name: string, input: Record<string, unknown>, who?: Principal): Promise<any> => {
    const r = await call(name, input, who);
    assert.ok(r.ok, `${name}: ${JSON.stringify(!r.ok && r.body)}`);
    return r.output;
  };
  const err = async (name: string, input: Record<string, unknown>, who?: Principal) => {
    const r = await call(name, input, who);
    assert.ok(!r.ok, `${name} should fail`);
    return r.body as { error: string; message: string; detail: Record<string, unknown> };
  };
  const one = (sql: string) => kit.pg.sql(sql);
  let mutation = 0;
  /** The app's own command, as a sync push. */
  const push = async (command: string, input: unknown) => {
    const r = await runMutation(kit.db, USER, { id: CLIENT, deviceId: DEVICE }, { id: ++mutation, changeId: randomUUID(), command, input, issuedAt: new Date().toISOString() }, 0, { commands: commandByName });
    assert.ok(r.status !== 'rejected', `${command}: ${JSON.stringify(r)}`);
    return r;
  };

  before(async () => {
    kit = await startKit([USER]);
    kit.pg.sql(`
      insert into app.devices (owner_id, id, platform, app_version) values ('${USER}', '${DEVICE}', 'android', '1.0');
      insert into sync.clients (id, owner_id, device_id, protocol) values ('${CLIENT}', '${USER}', '${DEVICE}', 1);`);
    // A small catalogue release of foods, as the seed writes it (migration owner, purging on).
    kit.pg.sql(`begin; select set_config('swole.purging', 'on', true);
      insert into app.catalog_releases (domain, rev, released_at) values ('foods', 1, now()) on conflict do nothing;
      insert into app.foods (owner_id, id, kind, current_revision, source_id, family_id, family_main, catalog_rev) values
        (${q(CATALOGUE)}, 'f-test-roti', 'food', 1, 'cofid', 'fam-roti', true, 1),
        (${q(CATALOGUE)}, 'f-test-chapati', 'food', 1, 'usda_sr', 'fam-roti', false, 1),
        (${q(CATALOGUE)}, 'f-test-dal', 'food', 1, 'cofid', null, false, 1);
      insert into app.food_revisions (owner_id, food_id, revision, name, basis_amount, basis_unit, catalog_rev, created_at, energy_j, protein_g, caffeine_mg) values
        (${q(CATALOGUE)}, 'f-test-roti', 1, 'Zorbloti, wholewheat', 100, 'g', 1, now(), 1200000, 9, null),
        (${q(CATALOGUE)}, 'f-test-chapati', 1, 'Zorbloti, plain', 100, 'g', 1, now(), 1250000, 8, null),
        (${q(CATALOGUE)}, 'f-test-dal', 1, 'Lentils, red, boiled', 100, 'g', 1, now(), 480000, 7, null);
      insert into app.food_aliases (owner_id, food_id, alias, lang) values (${q(CATALOGUE)}, 'f-test-dal', 'zorbmasoor dal', 'hinglish');
      commit;`);
    kit.pg.sql(`update app.profiles set birth_date = '1995-05-01', sex = 'male' where owner_id = ${q(USER)};`.replace('update', `begin; select set_config('swole.purging','on',true); update`) + ' commit;');
    // The user agreed to the health-data notice (DPDP): lifestyle writes need it.
    await push('give_consent', { purpose: 'health_data', noticeVersion: CONSENT_NOTICES.health_data.version });
    await push('log_measurements', { readings: [{ kind: 'height', value: 1.8 }], at: '2026-01-01T08:00:00+05:30' });
  });
  after(async () => {
    await kit?.stop();
  });

  test('find_foods: words in names or aliases, one food per family, its main first', async () => {
    const r = await ok('find_foods', { query: 'zorbloti' });
    assert.deepEqual(r.foods.map((f: { id: string }) => f.id), ['f-test-roti']);
    const dal = await ok('find_foods', { query: 'zorbmasoor dal' });
    assert.equal(dal.foods[0].id, 'f-test-dal');
    assert.equal(dal.foods[0].source.attribution.length > 0, true);
    // The seeded catalogue: the Indian set answers its own names first.
    const roti = await ok('find_foods', { query: 'roti' });
    assert.equal(roti.foods[0].id, 'f-in-roti');
    const missing = await err('find_foods', { query: 'roti' }, agent(['read']));
    assert.equal(missing.error, 'forbidden');
  });

  test('log_food on Postgres: default slots, frozen revision, scopes', async () => {
    const out = await ok('log_food', { at: '2026-12-19T13:05:00+05:30', items: [{ foodId: 'f-test-roti', amount: 80 }, { quick: { label: 'Chai', values: { energy_j: 300000, caffeine_mg: 40 } } }] });
    assert.equal(out.entries.length, 2);
    assert.equal(one(`select count(*) from app.meal_slots where owner_id = ${q(USER)};`), '4');
    assert.equal(one(`select count(*) from app.food_entry_quick_values where owner_id = ${q(USER)};`), '1');
    const day = await ok('get_day', { day: one(`select day from app.food_entries where id = ${q(out.entries[0].id)};`) });
    assert.equal(day.totals.find((t: { nutrient: string }) => t.nutrient === 'energy_j').total, 960000 + 300000);
    assert.equal((await err('log_food', { at: '2026-12-19T13:05:00+05:30', items: [{ foodId: 'f-test-roti', amount: 80 }] }, agent(['read', 'read:health']))).error, 'forbidden');
    assert.equal((await err('get_day', { day: '2026-12-19' }, agent(['read', 'write:workouts']))).error, 'forbidden');
  });

  test('a meal slot’s reminder on Postgres: set by the app, kept through update_meal_slots, never by an agent', async () => {
    const slot = one(`select id from app.meal_slots where owner_id = ${q(USER)} and name = 'Lunch';`);
    await push('set_meal_reminder', { mealSlotId: slot, reminderTime: '13:30' });
    assert.equal(one(`select reminder_time from app.meal_slots where id = ${q(slot)};`), '13:30:00');
    const slots = (await ok('get_day', { day: '2026-12-19' })).mealSlots as { id: string; name: string; usualTime: string | null; reminderTime: string | null }[];
    assert.equal(slots.find((s) => s.id === slot)!.reminderTime, '13:30');
    await push('update_meal_slots', { slots: slots.map((s) => ({ id: s.id, name: s.name, usualTime: s.usualTime })) });
    assert.equal(one(`select reminder_time from app.meal_slots where id = ${q(slot)};`), '13:30:00', 'kept');
    await push('set_meal_reminder', { mealSlotId: slot, reminderTime: null });
    assert.equal(one(`select coalesce(reminder_time::text, 'off') from app.meal_slots where id = ${q(slot)};`), 'off');
    assert.equal((await err('set_meal_reminder', { mealSlotId: slot, reminderTime: '13:30' })).error, 'forbidden');
  });

  test('own foods: an edit adds a revision (revisions are immutable), entries keep theirs until applied', async () => {
    const f = (await ok('create_food', { kind: 'food', name: 'Paneer, homemade', values: { energy_j: 1100000, protein_g: 18 } })).food;
    const [e] = (await ok('log_food', { at: '2026-12-19T13:05:00+05:30', items: [{ foodId: f.id, amount: 100 }] })).entries;
    const got = (await ok('get_food', { foodId: f.id })).food;
    await ok('update_food', { foodId: f.id, version: got.version, values: { energy_j: 1150000, protein_g: 19 } });
    assert.equal(one(`select count(*) from app.food_revisions where owner_id = ${q(USER)} and food_id = ${q(f.id)};`), '2');
    assert.equal(one(`select food_revision from app.food_entries where id = ${q(e.id)};`), '1');
    assert.equal((await ok('apply_food_to_past', { foodId: f.id })).moved, 1);
    assert.equal(one(`select food_revision from app.food_entries where id = ${q(e.id)};`), '2');
  });

  test('the guardrail on Postgres: proposed past the line, active once the app confirms it', async () => {
    await ok('log_weight', { massKg: 80, at: '2026-12-19T08:00:00+05:30' });
    const t = (kcal: number) => ({ energyJ: kcal * KCAL, proteinG: 160, fatG: 50, carbohydrateG: 150, fibreG: 25 });
    const p = (await ok('set_nutrition_plan', { effectiveFrom: '2026-12-21', phase: 'cut', rateKgPerWeek: -0.5, targets: { training: t(1300), rest: t(1300), fasting: t(700) } })).plan;
    assert.equal(p.status, 'proposed');
    assert.equal(one(`select status from app.nutrition_plans where id = ${q(p.id)};`), 'proposed');
    await push('confirm_nutrition_plan', { planId: p.id });
    assert.equal(one(`select status || ' ' || (confirmed_at is not null) from app.nutrition_plans where id = ${q(p.id)};`), 'active true');
    const ok2 = (await ok('set_nutrition_plan', { effectiveFrom: '2026-12-28', phase: 'maintain', rateKgPerWeek: 0, targets: { training: t(2600), rest: t(2400), fasting: t(900) } })).plan;
    assert.equal(ok2.status, 'active');
    // Within the confirmed range the agent's plan is active, and the database's check accepts it (the confirmation in force is the earlier plan's).
    const within = (await ok('set_nutrition_plan', { effectiveFrom: '2027-01-04', phase: 'cut', rateKgPerWeek: -0.5, targets: { training: t(1350), rest: t(1350), fasting: t(700) } })).plan;
    assert.equal(within.status, 'active');
    assert.equal(one(`select status || ' ' || (confirmed_at is null) from app.nutrition_plans where id = ${q(within.id)};`), 'active true');
    const again = await runMutation(kit.db, USER, { id: CLIENT, deviceId: DEVICE }, { id: ++mutation, changeId: randomUUID(), command: 'confirm_nutrition_plan', input: { planId: p.id }, issuedAt: new Date().toISOString() }, 0, { commands: commandByName });
    assert.equal(again.status, 'rejected', JSON.stringify(again));
    assert.match(JSON.stringify(again), /not waiting for a confirmation/);
  });

  test('sleep on Postgres: one main per day and source, moved by a mark, import keys unique', async () => {
    const night = (await ok('log_sleep', { startAt: '2026-12-18T23:00:00+05:30', endAt: '2026-12-19T06:30:00+05:30' })).sleep;
    const nap = (await ok('log_sleep', { startAt: '2026-12-19T14:00:00+05:30', endAt: '2026-12-19T14:40:00+05:30' })).sleep;
    assert.equal(night.isMain, true);
    assert.equal(nap.isMain, false);
    const v = one(`select version from app.sleep_sessions where id = ${q(nap.id)};`);
    await ok('update_sleep', { sleepId: nap.id, version: v, main: true });
    assert.equal(one(`select string_agg(id::text || ':' || is_main, ',' order by start_at) from app.sleep_sessions where owner_id = ${q(USER)};`), `${night.id}:false,${nap.id}:true`);
    await ok('log_sleep_checkin', { at: '2026-12-19T08:30:00+05:30', rested: 4, quality: 4, tags: ['stress'] });
    const list = await ok('list_sleep', { fromDay: '2026-12-19', toDay: '2026-12-19' });
    assert.equal(list.days[0].naps, 1);
    // Imported records: one row per (source, external id).
    const dup = `begin; select sync.begin(${q(USER)}::uuid, 'system', 'import', 'Import', null, ${q(randomUUID())}::uuid, null);
      insert into app.body_measurements (owner_id, id, at, utc_offset_min, kind_id, value, method, source_id, external_id) values
        (${q(USER)}, ${q(randomUUID())}, now(), 330, 'weight', 80, 'scale', ${manualSource(USER)}, 'hc-1'),
        (${q(USER)}, ${q(randomUUID())}, now(), 330, 'weight', 80.1, 'scale', ${manualSource(USER)}, 'hc-1'); commit;`;
    assert.throws(() => kit.pg.sql(dup), /weigh_ins_import|duplicate key/);
  });

  test('get_workout_fuel on Postgres: the night before, the food windows by instant across offsets, the weigh-in at or before the start', async () => {
    await ok('log_weight', { massKg: 79.5, at: '2026-12-17T07:00:00+05:30', method: 'manual', note: '' });
    await ok('log_food', { at: '2026-12-17T14:30:00+05:30', items: [{ quick: { label: 'Lunch', values: { energy_j: 2_000_000, protein_g: 25 } } }] });
    await ok('log_food', { at: '2026-12-17T13:00:00Z', items: [{ quick: { label: 'Bar', values: { energy_j: 800_000, protein_g: 20 } } }] });
    const r = await ok('get_workout_fuel', { startedAt: '2026-12-17T17:00:00+05:30', endedAt: '2026-12-17T18:00:00+05:30' });
    assert.deepEqual([r.before.entries, r.before.energyJ], [1, 2_000_000], 'lunch is 2.5 h before; nothing after');
    assert.deepEqual([r.after.entries, r.after.energyJ, r.after.proteinG], [1, 800_000, 20], '13:00Z is 18:30 in India, 30 min after the end');
    assert.equal(r.bodyMassKg, 79.5);
    const fuel = await ok('get_workout_fuel', { startedAt: '2026-12-19T09:00:00+05:30', endedAt: null });
    assert.equal(fuel.night.day, '2026-12-19');
    assert.equal(fuel.after, null);
  });

  test('health store imports on Postgres: the writing app as a source, a re-import the same row, steps per source, deletions, consents; agents never import', async () => {
    const at = new Date(Date.now() - 3_600_000).toISOString();
    const day = at.slice(0, 10);
    const input = {
      platform: 'health_connect',
      origins: [],
      records: [
        { kind: 'weight', externalId: 'hc-w1', origin: 'com.example.scale', at, massKg: 80.4, method: 'scale' },
        { kind: 'steps', origin: 'com.google.android.apps.fitness', day, steps: 7000 },
        { kind: 'composition', externalId: 'hc-c1', origin: 'com.example.scale', at, composition: 'bmr', value: 82 },
      ],
      deletions: [],
    };
    // Linking the store is consented to first: without it nothing is imported.
    const unlinked = await runMutation(kit.db, USER, { id: CLIENT, deviceId: DEVICE }, { id: ++mutation, changeId: randomUUID(), command: 'import_health_records', input, issuedAt: new Date().toISOString() }, 0, { commands: commandByName });
    assert.equal(unlinked.status, 'rejected');
    await push('give_consent', { purpose: 'health_connect', noticeVersion: CONSENT_NOTICES.health_connect.version });
    await push('import_health_records', input);
    await push('import_health_records', input);
    assert.equal(one(`select count(*) from app.body_measurements where external_id = 'hc-w1';`), '1');
    assert.equal(one(`select kind || ':' || package_name from app.data_sources where owner_id = ${q(USER)} and package_name = 'com.example.scale';`), 'health_connect:com.example.scale');
    assert.equal(one(`select steps from app.step_counts where owner_id = ${q(USER)} and day = ${q(day)};`), '7000');
    await push('import_health_records', { platform: 'health_connect', origins: [], records: [], deletions: [{ kind: 'weight', externalId: 'hc-w1' }] });
    assert.equal(one(`select count(*) from app.body_measurements where external_id = 'hc-w1';`), '0');
    const refused = await err('import_health_records', input);
    assert.equal(refused.error, 'forbidden');
    await push('withdraw_consent', { purpose: 'health_connect' });
    assert.equal(one(`select count(*) || ':' || count(withdrawn_at) from app.consents where owner_id = ${q(USER)} and purpose = 'health_connect';`), '1:1');
  });

  test('the private photo bucket refuses agent tokens; the owner uses their own folder', () => {
    const asUser = { role: 'authenticated' as const, uid: USER };
    const asAgent = { role: 'authenticated' as const, uid: USER, claims: { client_id: 'claude' } };
    kit.pg.sql(`insert into storage.objects (bucket_id, name, owner) values ('body-photos', '${USER}/${u(0x99)}.jpg', ${q(USER)});`, asUser);
    assert.equal(kit.pg.sql(`select count(*) from storage.objects where bucket_id = 'body-photos';`, asUser), '1');
    assert.equal(kit.pg.sql(`select count(*) from storage.objects where bucket_id = 'body-photos';`, asAgent), '0');
    assert.throws(() => kit.pg.sql(`insert into storage.objects (bucket_id, name, owner) values ('body-photos', '${USER}/${u(0x98)}.jpg', ${q(USER)});`, asAgent), /row-level security/);
    assert.throws(() => kit.pg.sql(`insert into storage.objects (bucket_id, name, owner) values ('body-photos', '${u(0x12)}/${u(0x97)}.jpg', ${q(USER)});`, asUser), /row-level security/);
  });
});
