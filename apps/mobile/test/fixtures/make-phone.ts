/**
 * Writes a phone's file as this version of the app leaves it, for the tests of the next one's update (ADR 0079):
 * run it on the released commit, with that version's own code.
 *   node --import tsx --conditions=@swole/source test/fixtures/make-phone.ts > phone-build-<n>.json   (from apps/mobile)
 * Synced to change 57, then a weight and a running workout it couldn't send.
 */
import { CONSENT_NOTICES, QUANTITIES } from '@swole/shared';
import { testEngine } from '../node-sqlite';

const ME = '00000000-0000-4000-8000-0000000000b1';
const MANUAL = '00000000-0000-4000-8000-0000000000d1';
let minute = 0;
const { engine, sql } = testEngine(ME, { now: () => new Date(Date.parse('2026-12-24T06:00:00.000Z') + ++minute * 1000) });
const insert = (table: string, row: Record<string, string | number | null>) =>
  sql.runSync(`INSERT INTO main."${table}" (${Object.keys(row).map((c) => `"${c}"`).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`, ...Object.values(row));
const UNITS: Partial<Record<string, string>> = { load: 'kg', body_mass: 'lb', distance: 'mi' };

async function main() {
  // What the server makes with an account.
  insert('profiles', { owner_id: ME, username: 'sam', display_name: 'Sam', birth_date: '1990-01-01', sex: 'unspecified', unit_system: 'custom', onboarded_at: '2026-12-01T10:00:00.000Z', created_at: '2026-12-01T10:00:00.000Z', seq: 3, version: 3 });
  insert('data_sources', { owner_id: ME, id: MANUAL, kind: 'manual', package_name: null, label: 'Typed in', seq: 1, version: 1 });
  insert('lifestyle_settings', { owner_id: ME, seq: 1, version: 1 });
  insert('privacy_settings', { owner_id: ME, seq: 1, version: 1 });
  insert('consents', { owner_id: ME, id: '00000000-0000-4000-8000-0000000000c1', purpose: 'health_data', notice_version: CONSENT_NOTICES.health_data.version, granted_at: '2026-12-01T10:00:00.000Z', withdrawn_at: null, seq: 2, version: 1 });
  for (const q of QUANTITIES) insert('unit_preferences', { owner_id: ME, quantity_id: q.id, unit_id: UNITS[q.id] ?? q.metric, seq: 3 });
  insert('body_measurements', { owner_id: ME, id: '00000000-0000-4000-8000-0000000000e1', at: '2026-12-01T10:00:00.000Z', utc_offset_min: 330, kind_id: 'height', value: 1.8, method: 'manual', source_id: MANUAL, seq: 3, version: 1 });

  const at = (day: string) => `${day}T08:00:00+05:30`;
  await engine.run('log_weight', { massKg: 80, at: at('2026-12-01') });
  await engine.run('log_weight', { massKg: 79.4, at: at('2026-12-20') });
  await engine.run('log_measurements', { readings: [{ kind: 'neck', value: 0.4 }], at: at('2026-12-20') });
  await engine.run('create_exercise', { name: 'Ring dip', muscles: [{ slug: 'chest', share: 1 }], bodyFraction: 0.95, metrics: ['load', 'reps'], oneSideAtATime: false });
  const [dip] = engine.read('exercises');
  await engine.run('create_template', { name: 'Push', exercises: [] });
  await engine.run('start_workout', { name: 'Push' });
  const [push] = engine.read('workouts');
  await engine.run('add_workout_exercise', { workoutId: push!.id, exerciseId: dip!.id } as never);
  await engine.run('complete_workout_set', { setId: engine.read('workout_sets')[0]!.id, done: true } as never);
  await engine.run('finish_workout', { workoutId: push!.id } as never);
  await engine.run('log_sleep', { startAt: '2026-12-22T23:00:00+05:30', endAt: '2026-12-23T06:30:00+05:30', main: true });
  engine.drafts.put('health', 'link', { platform: 'health_connect', linkedAt: '2026-12-20T07:00:00.000Z', tokens: {}, writes: [], historyReadAt: null, lastRunAt: null, lastError: null });

  // All that reached the server and came back.
  const sent = sql.getFirstSync<{ n: number }>('SELECT max(id) AS n FROM _pending')!.n;
  sql.execSync(`DELETE FROM _pending; DELETE FROM _pending_writes; DELETE FROM _shadow; DELETE FROM _meta WHERE key IN ('cursor', 'registered'); INSERT INTO _meta VALUES ('cursor', '57'), ('registered', '1')`);
  await engine.run('log_weight', { massKg: 79, at: at('2026-12-24') });
  await engine.run('start_workout', { name: 'Still going' });
  if (engine.status().pending !== 2 || sent < 9) throw new Error('not the phone it should be');

  const out: string[] = [];
  const text = (v: unknown) => (v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replaceAll("'", "''")}'`);
  const objects = sql.getAllSync<{ type: string; name: string; sql: string | null }>(`SELECT type, name, sql FROM main.sqlite_master WHERE name NOT LIKE 'sqlite_%'`);
  for (const o of objects) if (o.type === 'table') out.push(o.sql!);
  for (const o of objects)
    if (o.type === 'table')
      for (const row of sql.getAllSync<Record<string, unknown>>(`SELECT ${columns(o.name)} FROM main."${o.name}"`))
        out.push(`INSERT INTO "${o.name}" (${Object.keys(row).map((c) => `"${c}"`).join(', ')}) VALUES (${Object.values(row).map(text).join(', ')})`);
  for (const o of objects) if (o.type !== 'table' && o.sql) out.push(o.sql);
  console.log(JSON.stringify(out, null, 1));
}

/** Its stored columns: a generated one can't be written. */
function columns(table: string) {
  return sql.getAllSync<{ name: string; hidden: number }>(`PRAGMA main.table_xinfo("${table}")`).filter((c) => !c.hidden).map((c) => `"${c.name}"`).join(', ');
}
void main();
