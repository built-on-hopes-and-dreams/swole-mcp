// A phone with an account's lifestyle rows as the first sync brings them (the server makes the
// profile, lifestyle settings and the manual data source with the account), on the food pack, so
// diet screens' code runs through the engine exactly as on a phone that has not synced yet. The user
// has agreed to the health-data notice (lifestyle writes need it) unless `consented: false`.
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { CONSENT_NOTICES } from '@swole/shared';
import type { SqlDb } from '../src/data/sqlite';
import { testEngine } from './node-sqlite';

export const OWNER = '00000000-0000-4000-8000-00000000ab01';
export const PACK = join(import.meta.dirname, '../assets/foods/food-pack.db');

export function lifestyleEngine(o: { now?: () => Date; birthDate?: string; sex?: 'female' | 'male' | 'unspecified'; statureM?: number; consented?: boolean } = {}) {
  const t = testEngine(OWNER, { packs: [{ path: PACK, domain: 'foods' }], now: o.now });
  t.sql.runSync(
    `INSERT INTO main.profiles (owner_id, username, display_name, birth_date, sex, created_at, seq, version) VALUES (?, 'tester', 'Tester', ?, ?, '2026-01-01T00:00:00.000Z', 1, 1)`,
    OWNER,
    o.birthDate ?? '1995-05-10',
    o.sex ?? 'male',
  );
  t.sql.runSync(`INSERT INTO main.lifestyle_settings (owner_id, seq, version) VALUES (?, 1, 1)`, OWNER);
  const manual = randomUUID();
  t.sql.runSync(`INSERT INTO main.data_sources (owner_id, id, kind, package_name, label, seq, version) VALUES (?, ?, 'manual', NULL, 'Manual', 1, 1)`, OWNER, manual);
  // Onboarding's height.
  t.sql.runSync(
    `INSERT INTO main.body_measurements (owner_id, id, at, utc_offset_min, kind_id, value, method, source_id, seq, version) VALUES (?, ?, '2026-01-01T00:00:00.000Z', 330, 'height', ?, 'manual', ?, 1, 1)`,
    OWNER,
    randomUUID(),
    o.statureM ?? 1.78,
    manual,
  );
  if (o.consented !== false) consentTo(t.sql, OWNER);
  return t;
}

/** The user's open consent to the health-data notice, as a synced row (give_consent's). */
export function consentTo(sql: SqlDb, owner: string) {
  sql.runSync(
    `INSERT INTO main.consents (owner_id, id, purpose, notice_version, granted_at, withdrawn_at, seq, version) VALUES (?, ?, 'health_data', ?, '2026-01-01T00:00:00.000Z', NULL, 1, 1)`,
    owner,
    randomUUID(),
    CONSENT_NOTICES.health_data.version,
  );
}
