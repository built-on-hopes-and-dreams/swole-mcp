// Row-level security generated from the registry (build spec §4, §14 "RLS"), on a throwaway
// Postgres with the baseline and seeds (pg-harness.ts), as the API's role `swole_api`. An agent
// reads health rows only with read:health and private rows never; it writes only tables its scopes
// cover; one user never sees another's rows. Skips without Postgres binaries.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { OWNED_TABLES } from '@swole/shared';
import { PG_BIN, startPg, type Actor, type Pg } from './pg-harness.ts';
import { cs, manualSource, ownExercise, q, signUp, sleepSession, u, weighIn, workout } from './sql-fixtures.ts';

const A = u(0xa2);
const B = u(0xb2);
const agent = (scopes: string[], changeSet?: string): Actor => ({ owner: A, kind: 'agent', scopes, changeSet });

describe('row-level security', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let pg: Pg;
  const n = (actor: Actor, sql: string) => Number(pg.api(actor, `select count(*) from (${sql}) _c;`));

  before(async () => {
    pg = await startPg();
    pg.sql(signUp(A, B));
    pg.api(
      { owner: A, kind: 'app', changeSet: cs() },
      ownExercise(A, u(1)) +
        workout(A, { w: u(2), we: u(3), s: u(4), exercise: u(1) }) +
        weighIn(A, u(5)) +
        sleepSession(A, u(6)) +
        `insert into app.consents (owner_id, id, purpose, notice_version, granted_at) values (${q(A)}, ${q(u(7))}, 'health_data', 'v1', now());
         insert into app.cycle_markers (owner_id, id, day, flow_id, source_id) values (${q(A)}, ${q(u(8))}, '2026-12-19', 'light', ${manualSource(A)});
         insert into app.body_photos (owner_id, id, at, utc_offset_min, pose_id, storage_path, width, height, cipher, key_id)
           values (${q(A)}, ${q(u(9))}, now(), 330, 'front', '${A}/${u(9)}.jpg', 1200, 1600, 'aes-256-gcm', 'k1');
         insert into app.photo_keys (owner_id, key_id, created_at) values (${q(A)}, 'k1', now());`,
    );
  });
  after(async () => {
    await pg?.stop();
  });

  test('an agent without read:health reads no health rows and no health values in the change log', () => {
    const plain = agent(['read', 'write:workouts']);
    assert.equal(n(plain, `select 1 from app.workouts`), 1, 'training rows are readable');
    // The user's own rows (catalogue foods are public reference data, readable by every principal).
    for (const t of OWNED_TABLES.filter((x) => x.readClass === 'health')) assert.equal(n(plain, `select 1 from app.${t.name} where owner_id = ${q(A)}`), 0, t.name);
    assert.equal(n(plain, `select 1 from sync.change_rows where read_class = 'health'`), 0);
    assert.ok(n(plain, `select 1 from sync.change_rows where read_class = 'training'`) > 0);
    // The fixture's change set wrote health and private rows: its input, output and notices carry their values.
    assert.equal(n(plain, `select 1 from sync.change_sets`), 0, 'a change set is hidden with its most private row (review 1, finding 6)');
    assert.equal(n({ owner: A, kind: 'app' }, `select 1 from sync.change_sets`), 1);
    const health = agent(['read', 'read:health']);
    assert.equal(n(health, `select 1 from app.body_measurements`), 1);
    assert.equal(n(health, `select 1 from app.sleep_sessions`), 1);
    assert.ok(n(health, `select 1 from sync.change_rows where read_class = 'health'`) > 0);
  });

  test('an agent never reads private rows (consents, cycle markers, photos and their key), whatever it was granted', () => {
    const all = agent(['read', 'read:health', 'write:workouts', 'write:templates', 'write:routines', 'write:exercises', 'write:diet', 'write:body', 'write:sleep']);
    for (const t of OWNED_TABLES.filter((x) => x.readClass === 'private')) {
      assert.equal(n(all, `select 1 from app.${t.name}`), 0, t.name);
      assert.equal(n({ owner: A, kind: 'app' }, `select 1 from app.${t.name}`), 1, `${t.name}: the app reads it`);
    }
    assert.equal(n(all, `select 1 from sync.change_rows where read_class = 'private'`), 0);
  });

  test("an agent can't write a table outside its scopes, or one no agent may write", () => {
    const templates = (id: string) => `insert into app.templates (owner_id, id, name, created_at, updated_at) values (${q(A)}, ${q(id)}, 'Agent plan', now(), now());`;
    assert.throws(() => pg.api(agent(['read', 'write:workouts'], cs()), templates(u(20))), /row-level security/);
    pg.api(agent(['read', 'write:templates'], cs()), templates(u(21)));
    const all = ['read', 'read:health', 'write:workouts', 'write:templates', 'write:routines', 'write:exercises', 'write:diet', 'write:body', 'write:sleep'];
    assert.throws(
      () => pg.api(agent(all, cs()), `insert into app.shares (owner_id, id, kind, workout_id, audience, created_at, updated_at) values (${q(A)}, ${q(u(22))}, 'workout', ${q(u(2))}, 'friends', now(), now());`),
      /row-level security/,
    );
    assert.throws(() => pg.api(agent(all, cs()), `update app.profiles set display_name = 'Agent' where owner_id = ${q(A)};`), /row-level security/);
    assert.equal(pg.api(agent(['read', 'write:workouts'], cs()), `with x as (delete from app.body_measurements returning 1) select count(*) from x;`), '0');
  });

  test("one user never sees or changes another's rows", () => {
    const b: Actor = { owner: B, kind: 'app' };
    for (const t of OWNED_TABLES) assert.equal(n(b, `select 1 from app.${t.name} where owner_id = ${q(A)}`), 0, t.name);
    assert.equal(n(b, `select 1 from sync.change_rows where owner_id = ${q(A)}`), 0);
    assert.equal(n(b, `select 1 from sync.change_sets where owner_id = ${q(A)}`), 0);
    assert.equal(pg.api({ owner: B, kind: 'app', changeSet: cs() }, `with x as (update app.workouts set name = 'Mine now' returning 1) select count(*) from x;`), '0');
    assert.throws(() => pg.api({ owner: B, kind: 'app', changeSet: cs() }, weighIn(A, u(30)).replace(manualSource(A), manualSource(B))), /row-level security|write outside/);
  });

  test("a change set is as private as its command and its rows; agents read only what their scopes cover (review 1, finding 6)", () => {
    const body = agent(['read', 'read:health', 'write:body'], cs());
    pg.api(body, weighIn(A, u(40)));
    const training = agent(['read', 'write:templates'], cs());
    pg.api(training, `insert into app.templates (owner_id, id, name, created_at, updated_at) values (${q(A)}, ${q(u(41))}, 'Plan', now(), now());`);
    assert.equal(pg.sql(`select read_class from sync.change_sets where id = ${q(body.changeSet!)};`), 'health', 'raised by the row it wrote');
    const plain = agent(['read']);
    assert.equal(n(plain, `select 1 from sync.change_sets where id = ${q(body.changeSet!)}`), 0);
    assert.equal(n(plain, `select 1 from sync.change_sets where id = ${q(training.changeSet!)}`), 1);
    assert.equal(n(agent(['read', 'read:health']), `select 1 from sync.change_sets where id = ${q(body.changeSet!)}`), 1);
  });

  test("an agent inserts only its own unit's change set and updates only its outcome and what it undoes (review 1, finding 6)", () => {
    const set = (id: string, actor = 'test-agent') =>
      `insert into sync.change_sets (owner_id, id, status, actor_kind, actor_id, actor_name, command, input, read_class, issued_at) values (${q(A)}, ${q(id)}, 'committed', 'agent', ${q(actor)}, 'Claude', 'x', '{}', 'training', now());`;
    const mine = cs();
    // Another id than the unit's, or another actor: refused.
    assert.throws(() => pg.sql(`begin; set local role swole_api; select sync.begin(${q(A)}, 'agent', 'test-agent', 'Claude', 'read', ${q(mine)}, null); ${set(cs())} commit;`), /row-level security/);
    assert.throws(() => pg.sql(`begin; set local role swole_api; select sync.begin(${q(A)}, 'agent', 'test-agent', 'Claude', 'read', ${q(mine)}, null); ${set(mine, 'someone-else')} commit;`), /row-level security/);
    // Another change set's outcome can't be touched, nor its input; one can be marked undone only by the unit's own change set.
    const other = pg.sql(`select id from sync.change_sets where owner_id = ${q(A)} and read_class = 'training' limit 1;`);
    assert.equal(n(agent(['read']), `select 1 from sync.change_sets where id = ${q(other)}`), 1, 'visible to the agent');
    const unit = (body: string) => pg.sql(`begin; set local role swole_api; select sync.begin(${q(A)}, 'agent', 'test-agent', 'Claude', 'read', ${q(mine)}, null) \\g /dev/null\n${body}\ncommit;`);
    assert.throws(() => unit(`update sync.change_sets set output = '{"forged":true}' where id = ${q(other)};`), /row-level security/);
    assert.throws(() => unit(`update sync.change_sets set input = '{}' where id = ${q(other)};`), /permission denied/);
    assert.throws(() => unit(`update sync.change_sets set undone_by_id = ${q(cs())} where id = ${q(other)};`), /row-level security/);
  });

  test('the API sees only the caller\'s own account row (review 1, finding 6)', () => {
    assert.equal(n({ owner: A, kind: 'app' }, `select 1 from app.accounts`), 1);
    assert.equal(n(agent(['read']), `select 1 from app.accounts where id <> ${q(A)}`), 0);
  });

  test('a scope is granted only with the scope it requires, whichever order its rows come in (review 1, finding 7)', () => {
    const grant = (scopes: string[]) =>
      pg.api({ owner: A, kind: 'app' }, `insert into app.access_grants (owner_id, principal_kind, principal_id) values (${q(A)}, 'agent', 'needs') on conflict do nothing;
        delete from app.access_grant_scopes where owner_id = ${q(A)} and principal_id = 'needs';
        ${scopes.map((sc) => `insert into app.access_grant_scopes values (${q(A)}, 'agent', 'needs', ${q(sc)});`).join('\n')}`);
    assert.throws(() => grant(['read', 'write:body']), /access_grant_scopes__scope_id__requires/);
    grant(['read', 'write:body', 'read:health']);
    assert.equal(pg.sql(`set role swole_api; select scopes from app.principal_of(${q(A)}, 'needs');`), 'read,read:health,write:body');
    assert.throws(() => pg.api({ owner: A, kind: 'app' }, `delete from app.access_grant_scopes where owner_id = ${q(A)} and principal_id = 'needs' and scope_id = 'read:health';`), /requires|granted only with/);
    pg.api({ owner: A, kind: 'app' }, `delete from app.access_grants where owner_id = ${q(A)} and principal_id = 'needs';`);
  });

  test('a disconnected agent has no principal (the runner answers forbidden)', () => {
    assert.equal(pg.sql(`set role swole_api; select count(*) from app.principal_of(${q(A)}, 'claude-ai');`), '0');
    pg.api({ owner: A, kind: 'app' }, `insert into app.access_grants (owner_id, principal_kind, principal_id, display_name) values (${q(A)}, 'agent', 'claude-ai', 'Claude');
      insert into app.access_grant_scopes values (${q(A)}, 'agent', 'claude-ai', 'read'), (${q(A)}, 'agent', 'claude-ai', 'write:workouts');`);
    assert.equal(pg.sql(`set role swole_api; select scopes from app.principal_of(${q(A)}, 'claude-ai');`), 'read,write:workouts');
    assert.throws(() => pg.api(agent(['read'], undefined), `insert into app.access_grants (owner_id, principal_kind, principal_id) values (${q(A)}, 'agent', 'self-granted');`), /row-level security/);
  });
});
