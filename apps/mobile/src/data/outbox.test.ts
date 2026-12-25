// Commands an earlier app version queued and could not send, after the update that renamed them (ADR 0073).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commandByName } from '@swole/shared';
import { upgradeCommand } from './outbox';
import { prepareUserDb, writeMeta } from './schema';
import { nodeSqlite, testEngine } from '../../test/node-sqlite';

const AT = '2026-12-25T03:30:00.000Z';
const ID = '11111111-1111-4111-8111-111111111111';
/** What build 11 queued, and what is sent for it now. */
const CASES: [string, Record<string, unknown>, [string, Record<string, unknown>][]][] = [
  ['log_measurements', { readings: [{ siteId: 'upper_arm', side: 'left', pose: 'flexed', lengthM: 0.38 }], at: AT, note: '' }, [['log_measurements', { readings: [{ kind: 'upper_arm', side: 'left', pose: 'flexed', value: 0.38 }], at: AT, note: '' }]]],
  ['update_measurement', { readingId: ID, lengthM: 0.39 }, [['update_measurement', { readingId: ID, value: 0.39 }]]],
  ['update_weigh_in', { weighInId: ID, massKg: 79.5, note: 'new scale' }, [['update_measurement', { readingId: ID, value: 79.5, note: 'new scale' }]]],
  ['delete_weigh_in', { weighInId: ID }, [['delete_measurement', { readingId: ID }]]],
  ['update_lifestyle_settings', { trackedSites: [{ siteId: 'neck', side: 'none', pose: 'none' }] }, [['update_lifestyle_settings', { trackedMeasurements: [{ kind: 'neck', side: 'none', pose: 'none' }] }]]],
  ['update_lifestyle_settings', { stepTarget: 9000 }, [['update_lifestyle_settings', { stepTarget: 9000 }]]],
  ['update_profile', { statureM: 1.8 }, [['log_measurements', { readings: [{ kind: 'height', value: 1.8 }], at: AT, note: '' }]]],
  ['update_profile', { displayName: 'Mike', statureM: 1.8 }, [['update_profile', { displayName: 'Mike' }], ['log_measurements', { readings: [{ kind: 'height', value: 1.8 }], at: AT, note: '' }]]],
  ['log_weight', { massKg: 80, at: AT }, [['log_weight', { massKg: 80, at: AT }]]],
  [
    'complete_onboarding',
    { birthDate: '1995-04-02', sex: 'male', statureM: 1.8, weighIn: { massKg: 80, at: '2026-12-25T09:00:00+05:30' } },
    [['complete_onboarding', { birthDate: '1995-04-02', sex: 'male', measurements: [{ kind: 'weight', value: 80 }, { kind: 'height', value: 1.8 }], at: '2026-12-25T09:00:00+05:30' }]],
  ],
];

test('every command that changed is sent in today’s words, and today’s own words pass through', () => {
  for (const [command, input, want] of CASES) {
    const got = upgradeCommand({ command, input }, AT);
    assert.deepEqual(got.map((c) => [c.command, c.input]), want, command);
    for (const c of got) {
      assert.ok(commandByName(c.command)!.input.safeParse(c.input).success, `${c.command} takes it`);
      assert.deepEqual(upgradeCommand(c, AT), [c], 'already upgraded: unchanged');
    }
  }
  const custom = { system: 'custom', custom: { load: 'kg', stature: 'ft_in' } };
  assert.deepEqual(upgradeCommand({ command: 'update_profile', input: { units: custom } }, AT)[0]!.input, { units: { system: 'custom', custom: { load: 'kg' } } });
});

test('an update keeps the queue: renamed in place, in order, the part split off sent last, and shown again on the new mirror', async () => {
  const sql = nodeSqlite();
  sql.execSync(`ATTACH DATABASE ':memory:' AS cat`);
  prepareUserDb(sql);
  const queue = (id: number, command: string, input: unknown) =>
    sql.runSync('INSERT INTO _pending (id, change_id, command, input, issued_at, base_seq) VALUES (?, ?, ?, ?, ?, 3)', id, `00000000-0000-4000-8000-00000000000${id}`, command, JSON.stringify(input), AT);
  queue(1, 'update_profile', { displayName: 'Mike', statureM: 1.8 });
  queue(2, 'delete_weigh_in', { weighInId: ID });
  sql.runSync("INSERT INTO _pending (id, change_id, command, input, issued_at, base_seq, state, result) VALUES (0, ?, 'update_weigh_in', ?, ?, 3, 'sent', '{}')", '00000000-0000-4000-8000-000000000009', JSON.stringify({ weighInId: ID, massKg: 80 }), AT);
  sql.runSync("INSERT INTO drafts (kind, id, value) VALUES ('health', 'link', '{}')");
  sql.runSync('INSERT INTO _rejected (change_id, command, input, error, at) VALUES (?, ?, ?, ?, ?)', ID, 'update_weigh_in', JSON.stringify({ weighInId: ID, massKg: 80 }), '{}', AT);
  writeMeta(sql, 'mutation_id', '2');
  writeMeta(sql, 'mirror_hash', 'build 11');
  const { engine } = testEngine('00000000-0000-4000-8000-00000000ab07', { sql });
  const sent = sql.getAllSync<{ id: number; change_id: string; command: string }>('SELECT id, change_id, command FROM _pending ORDER BY id');
  assert.deepEqual(sent.map((m) => [m.id, m.command]), [[0, 'update_measurement'], [1, 'update_profile'], [2, 'delete_measurement'], [3, 'log_measurements']]);
  assert.equal(new Set(sent.map((m) => m.change_id)).size, 4);
  assert.equal(sql.getFirstSync<{ value: string }>(`SELECT value FROM _meta WHERE key = 'mutation_id'`)!.value, '3', 'the next change is numbered after them');
  assert.equal(sql.getFirstSync<{ command: string }>('SELECT command FROM _rejected')!.command, 'update_measurement');
  assert.equal(sql.getAllSync('SELECT * FROM drafts').length, 1, 'what only this phone holds stays');
  assert.ok(engine);
});
