// The generated row codecs (rows.gen.ts) carry the baseline's CHECKs: column bounds, row rules,
// code-point lengths, and WRITE leaves out generated columns, seq and version.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROW, SCHEMA, WRITE } from '../index.ts';

const A = '00000000-0000-4000-8000-00000000000a';
const weighIn = { owner_id: A, id: '00000000-0000-4000-8000-000000000001', at: '2026-12-19T01:30:00.000Z', utc_offset_min: 330, kind_id: 'weight', side: 'none', pose: 'none', value: 80, method: 'scale', source_id: A, external_id: null, note: '' };

test('a weigh-in: bounds from its CHECKs; WRITE has no generated day, seq or version', () => {
  assert.ok(WRITE.body_measurements.safeParse(weighIn).success);
  assert.ok(!WRITE.body_measurements.safeParse({ ...weighIn, value: 0 }).success);
  assert.ok(!WRITE.body_measurements.safeParse({ ...weighIn, method: 'guess' }).success);
  assert.ok(!WRITE.body_measurements.safeParse({ ...weighIn, day: '2026-12-19' }).success, 'strict: day is generated');
  assert.ok(ROW.body_measurements.safeParse({ ...weighIn, day: '2026-12-19', seq: 3, version: 3 }).success);
  assert.deepEqual(SCHEMA.body_measurements.write, ['owner_id', 'id', 'at', 'utc_offset_min', 'kind_id', 'side', 'pose', 'value', 'method', 'source_id', 'external_id', 'note']);
});

test('lengths count code points, as char_length does', () => {
  const p = { owner_id: A, username: null, display_name: '💪'.repeat(40), provider_avatar_url: null, avatar_path: null, birth_date: null, sex: null, unit_system: 'metric', onboarded_at: null, created_at: '2026-12-19T00:00:00.000Z' };
  assert.ok(WRITE.profiles.safeParse(p).success);
  assert.ok(!WRITE.profiles.safeParse({ ...p, display_name: '💪'.repeat(41) }).success);
  assert.ok(!WRITE.profiles.safeParse({ ...p, avatar_path: '00000000-0000-4000-8000-00000000000b/x.jpg' }).success, 'another user’s folder');
  assert.ok(WRITE.profiles.safeParse({ ...p, avatar_path: `${A}/x.jpg` }).success);
});

test('row rules: a set value only for a declared column; a check-in on its own local day', () => {
  const set = { owner_id: A, id: A, template_id: A, template_exercise_id: A, position: 'a', set_type_id: 'main', metric_mask: 9, m_load: 100, m_added_load: null, m_assistance: null, m_reps: 5, m_duration: null, m_rest: null, m_distance: null, m_pace: null, m_body_mass: null, m_speed: null, m_calories: null, m_level: null, m_height: null, rest_s: null, note: '', superset_position: null };
  assert.ok(WRITE.template_sets.safeParse(set).success);
  assert.ok(!WRITE.template_sets.safeParse({ ...set, m_distance: 5 }).success);
  const checkin = { owner_id: A, day: '2026-12-19', at: '2026-12-18T19:00:00.000Z', utc_offset_min: 330, rested: 4, quality: 3, note: '' };
  assert.ok(WRITE.sleep_checkins.safeParse(checkin).success, '00:30 local is the 19th');
  assert.ok(!WRITE.sleep_checkins.safeParse({ ...checkin, at: '2026-12-18T18:00:00.000Z' }).success);
});
