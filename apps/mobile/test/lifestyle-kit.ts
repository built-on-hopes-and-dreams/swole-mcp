// A phone with an account's lifestyle rows as the first sync brings them (the server makes the
// profile, lifestyle settings and the manual data source with the account), on the food pack, so
// diet screens' code runs through the engine exactly as on a phone that has not synced yet.
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { testEngine } from './node-sqlite';

export const OWNER = '00000000-0000-4000-8000-00000000ab01';
export const PACK = join(import.meta.dirname, '../assets/foods/food-pack.db');

export function lifestyleEngine(o: { now?: () => Date; birthDate?: string; sex?: 'female' | 'male' | 'unspecified'; statureM?: number } = {}) {
  const t = testEngine(OWNER, { packs: [{ path: PACK }], now: o.now });
  t.sql.runSync(
    `INSERT INTO main.profiles (owner_id, username, display_name, birth_date, sex, stature_m, created_at, seq, version) VALUES (?, 'tester', 'Tester', ?, ?, ?, '2026-01-01T00:00:00.000Z', 1, 1)`,
    OWNER,
    o.birthDate ?? '1995-05-10',
    o.sex ?? 'male',
    o.statureM ?? 1.78,
  );
  t.sql.runSync(`INSERT INTO main.lifestyle_settings (owner_id, seq, version) VALUES (?, 1, 1)`, OWNER);
  t.sql.runSync(`INSERT INTO main.data_sources (owner_id, id, kind, package_name, label, seq, version) VALUES (?, ?, 'manual', NULL, 'Manual', 1, 1)`, OWNER, randomUUID());
  return t;
}
