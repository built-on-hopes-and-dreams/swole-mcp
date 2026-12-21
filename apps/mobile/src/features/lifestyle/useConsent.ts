import type { ConsentPurpose } from '@swole/shared';
import { useLocal } from '../../data/hooks';
import { useUserScope } from '../../user/UserScope';
import { consentState, type ConsentState } from './consent';

/** A consent's state, live (another phone's agreement or withdrawal shows as it syncs). */
export function useConsent(purpose: ConsentPurpose): ConsentState {
  const { engine } = useUserScope();
  return useLocal(engine, ['consents'], () => consentState(engine, purpose), [purpose]);
}
