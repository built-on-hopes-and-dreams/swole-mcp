import { useState } from 'react';
import { View } from 'react-native';
import { CONSENT_NOTICES } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { GhostButton } from '../../ui/Button';
import { TextButton } from '../../ui/TextButton';
import { Body, Kicker, Label } from '../../ui/Text';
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
    <View style={{ gap: t.space.sm }}>
      <Kicker>Consent</Kicker>
      <Body>
        {consent.open
          ? `You agreed on ${dateText(consent.open.grantedAt)} to Swole keeping your food, body and sleep data${consent.current ? '.' : ' (an earlier notice; the Lifestyle tab asks about the new one).'}`
          : 'Not agreed: Swole records no food, body fat, measurements, photos or sleep.'}
      </Body>
      <TextButton label={open ? 'Hide the notice' : 'Read the notice'} onPress={() => setOpen(!open)} />
      {open ? <ConsentNotice purpose="health_data" /> : null}
      {consent.open ? <GhostButton label="Withdraw consent" tone="danger" onPress={() => void withdraw()} /> : <GhostButton label="Agree" tone="accent" onPress={agree} />}
      <Label>Withdrawing stops new records; what you logged stays to export or erase in Your data.</Label>
    </View>
  );
}
