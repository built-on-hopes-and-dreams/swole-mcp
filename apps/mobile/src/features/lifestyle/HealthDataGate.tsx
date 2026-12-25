import { useState, type ReactNode } from 'react';
import { CONSENT_NOTICES } from '@swole/shared';
import { quiet } from '../diet/actions';
import { ConsentNotice } from '../health/ConsentNotice';
import { useUserScope } from '../../user/UserScope';
import { useConsent } from './useConsent';

/**
 * Lifestyle's first use (lifestyle X-7, 2.12; DPDP Rules rule 3): until the user agrees to the current
 * health-data notice, the notice stands in for what it guards (the Lifestyle tab, linking a health
 * store); agreeing records it (give_consent) and the guarded screen shows at once. A changed notice is
 * asked again. `without` stays in reach under the notice: what needs no consent (weight and height).
 */
export function HealthDataGate({ children, without }: { children: ReactNode; without?: ReactNode }) {
  const { engine } = useUserScope();
  const consent = useConsent('health_data');
  const [busy, setBusy] = useState(false);
  if (consent.current) return <>{children}</>;
  const agree = async () => {
    setBusy(true);
    try {
      await quiet(engine, 'give_consent', { purpose: 'health_data', noticeVersion: CONSENT_NOTICES.health_data.version });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <ConsentNotice purpose="health_data" agreeLabel={consent.open ? 'Agree to the updated notice' : 'Agree and start'} busy={busy} onAgree={() => void agree()} />
      {without}
    </>
  );
}
