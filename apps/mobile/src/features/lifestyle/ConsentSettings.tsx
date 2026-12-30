import { useState } from 'react';
import { View } from 'react-native';
import { CONSENT_NOTICES } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { GroupRow } from '../../ui/FormGroup';
import { Section } from '../../ui/Section';
import { NavRow } from '../../ui/NavRow';
import { Body } from '../../ui/Text';
import { useDialog } from '../../ui/dialog/DialogHost';
import { useUserScope } from '../../user/UserScope';
import { quiet } from '../diet/actions';
import { ConsentNotice } from '../health/ConsentNotice';
import { useConsent } from './useConsent';

const dateText = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * Profile > Lifestyle > Consent (DPDP, lifestyle X-7): whether the user agreed to the health-data
 * notice and when, the notice to read again, and Withdraw (asked once more; nothing more is recorded
 * after it, what was logged stays to export or erase) or Agree when not in force.
 */
export function ConsentSettings() {
  const t = useTheme();
  const { engine } = useUserScope();
  const dialog = useDialog();
  const consent = useConsent('health_data');
  const [open, setOpen] = useState(false);
  const withdraw = async () => {
    const yes = await dialog.confirm({
      title: 'Withdraw consent?',
      message: CONSENT_NOTICES.health_data.withdraw,
      confirmLabel: 'Withdraw',
      tone: 'danger',
    });
    if (yes) await quiet(engine, 'withdraw_consent', { purpose: 'health_data' });
  };
  const agree = () => void quiet(engine, 'give_consent', { purpose: 'health_data', noticeVersion: CONSENT_NOTICES.health_data.version });
  return (
    <View style={{ gap: t.space.md }}>
      <Section title="Consent">
      <GroupRow><Body>
        {consent.open
          ? `Agreed on ${dateText(consent.open.grantedAt)}`
          : 'Not agreed'}
      </Body></GroupRow>
      <NavRow title={open ? 'Hide what you agreed to' : 'What this covers'} tone="accent" onPress={() => setOpen(!open)} />
      {consent.open ? <NavRow title="Withdraw consent" tone="danger" onPress={() => void withdraw()} /> : <NavRow title="Agree" tone="accent" onPress={agree} />}
      </Section>
      {open ? <ConsentNotice purpose="health_data" /> : null}
    </View>
  );
}
