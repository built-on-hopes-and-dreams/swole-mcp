// Privacy parity (build spec §9.4): for every audience × viewer tier × account visibility × minor,
// app.can_view on real rows (friendships, blocks, settings, birth dates) answers as the one written
// rule, audienceAllows; a workout's own audience overrides the setting; the truth table equals the
// TypeScript evaluation row for row. Skips without Postgres binaries.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { AUDIENCES, VIEWER_TIERS, audienceAllows, audienceRules, type Audience, type RuleTier } from '@swole/shared';
import { PG_BIN, startPg, type Pg } from './pg-harness.ts';
import { signUp, u } from './sql-fixtures.ts';

const OWNER = u(1);
const VIEWERS: Record<RuleTier, string> = { self: OWNER, friend: u(2), other: u(3), blocked: u(4) };
const ADULT = '1990-01-01';
const CHILD = '2012-01-01';

describe('privacy parity', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let pg: Pg;
  /** Owner-side settings, written as seeds are (no change log). */
  const setOwner = (account: 'private' | 'public', minor: boolean, kind: string, audience: Audience) =>
    pg.sql(`set swole.purging = 'on';
      update app.profiles set birth_date = '${minor ? CHILD : ADULT}' where owner_id = '${OWNER}';
      update app.privacy_settings set account_visibility = '${account}' where owner_id = '${OWNER}';
      update app.privacy_audiences set audience = '${audience}' where owner_id = '${OWNER}' and privacy_kind = '${kind}';
      reset swole.purging;`);
  const canView = (viewer: string, kind: string, item?: string) =>
    pg.sql(`select app.can_view('${viewer}', '${OWNER}', '${kind}'${item ? `, '${item}'` : ''});`) === 't';

  before(async () => {
    pg = await startPg();
    pg.sql(signUp(...Object.values(VIEWERS).filter((v, i, a) => a.indexOf(v) === i)));
    pg.sql(`insert into app.friendships (user_a, user_b) values (least('${OWNER}'::uuid, '${VIEWERS.friend}'::uuid), greatest('${OWNER}'::uuid, '${VIEWERS.friend}'::uuid));
            insert into app.blocks (blocker_id, blocked_id) values ('${VIEWERS.blocked}', '${OWNER}');`);
  });
  after(async () => {
    await pg?.stop();
  });

  test('the truth table in the database equals the TypeScript evaluation, row for row', () => {
    const key = (r: object) => JSON.stringify(r);
    const db = pg
      .json<{ audience: string; viewer_tier: string; account_visibility: string; owner_minor: boolean; allowed: boolean }[]>(`select json_agg(r) from app.audience_rules r;`)
      .map((r) => ({ audience: r.audience, tier: r.viewer_tier, account: r.account_visibility, minor: r.owner_minor, allowed: r.allowed }))
      .map(key)
      .sort();
    const ts = audienceRules()
      .map((r) => ({ audience: r.audience, tier: r.viewerTier, account: r.accountVisibility, minor: r.ownerMinor, allowed: r.allowed }))
      .map(key)
      .sort();
    assert.equal(db.length, 48);
    assert.deepEqual(db, ts);
  });

  test('app.can_view on real rows answers as audienceAllows for all 48 combinations', () => {
    let checked = 0;
    for (const account of ['private', 'public'] as const)
      for (const minor of [false, true])
        for (const audience of AUDIENCES) {
          setOwner(account, minor, 'stats', audience);
          for (const tier of VIEWER_TIERS) {
            assert.equal(canView(VIEWERS[tier], 'stats'), audienceAllows(audience, tier, account, minor), `${audience} ${tier} ${account} minor=${minor}`);
            checked++;
          }
        }
    assert.equal(checked, 48);
  });

  test("a workout's own audience overrides the workouts setting; default follows it", () => {
    for (const setting of AUDIENCES)
      for (const own of ['default', ...AUDIENCES] as const) {
        setOwner('public', false, 'workouts', setting);
        const effective = own === 'default' ? setting : own;
        for (const tier of VIEWER_TIERS)
          assert.equal(canView(VIEWERS[tier], 'workouts', own), audienceAllows(effective, tier, 'public', false), `setting ${setting}, own ${own}, ${tier}`);
      }
  });

  test('the profile previews: the stand-in friend is a friend, the stand-in stranger is not', () => {
    setOwner('private', false, 'stats', 'friends');
    assert.equal(canView('00000000-0000-0000-0000-00000000f001', 'stats'), true);
    assert.equal(canView('00000000-0000-0000-0000-000000000000', 'stats'), false);
  });
});
