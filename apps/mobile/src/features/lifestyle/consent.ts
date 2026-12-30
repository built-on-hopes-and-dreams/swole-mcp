/**
 * The user's DPDP consents as this phone holds them (lifestyle X-7, 2.12): the open one for a purpose
 * (give_consent / withdraw_consent rows, synced), and whether it is to the notice shown now. Lifestyle
 * writes need an open health-data consent (the commands refuse without one); the app asks again when
 * the notice is about other data or purposes.
 */
import { consentHolds, type ConsentPurpose } from '@swole/shared';
import type { Engine } from '../../data/engine';

export interface ConsentState {
  /** The consent in force, if any. */
  open: { version: string; grantedAt: string } | null;
  /** It holds for the current notice (`consentHolds`). */
  current: boolean;
}

export function consentState(engine: Engine, purpose: ConsentPurpose): ConsentState {
  const row = engine.read('consents', { purpose, withdrawn_at: null }, [], 1)[0];
  const open = row ? { version: String(row.notice_version), grantedAt: String(row.granted_at) } : null;
  return { open, current: open != null && consentHolds(purpose, open.version) };
}

/** True when lifestyle data may be recorded (an open health-data consent, any version). */
export const healthDataAllowed = (engine: Engine) => consentState(engine, 'health_data').open != null;
