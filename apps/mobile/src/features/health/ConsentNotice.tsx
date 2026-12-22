import { Linking, View } from 'react-native';
import { CONSENT_NOTICES, type ConsentPurpose } from '@swole/shared';
import { legalContacts } from '../../lib/env';
import { useTheme } from '../../theme/ThemeProvider';
import { PrimaryButton } from '../../ui/Button';
import { TextButton } from '../../ui/TextButton';
import { Body, Kicker, Label } from '../../ui/Text';

/**
 * A DPDP consent notice (lifestyle X-7, 2.12; DPDP Rules 2025 rule 3): each item of personal data with
 * its purpose, what agreeing makes possible, how to withdraw, the user's rights and where to raise a
 * grievance, then (when asked for) one button that records the consent (`give_consent` with the notice's version). The
 * text is the shared notice, so the version agreed to is the text shown. The grievance contact and the
 * privacy policy come from this build's settings; a build without them says so instead of hiding it.
 */
export function ConsentNotice({ purpose, agreeLabel, busy, onAgree }: { purpose: ConsentPurpose; agreeLabel?: string; busy?: boolean; onAgree?: () => void }) {
  const t = useTheme();
  const n = CONSENT_NOTICES[purpose];
  const legal = legalContacts();
  return (
    <View style={{ gap: t.space.md }}>
      <Kicker>{n.title}</Kicker>
      <View style={{ gap: t.space.sm }}>
        {n.items.map((i) => (
          <View key={i.data} style={{ gap: t.space.xs, paddingBottom: t.space.sm, borderBottomWidth: t.effects.hairline, borderColor: t.colors.line }}>
            <Body weight="500">{i.data}</Body>
            <Label>{`For: ${i.purpose}`}</Label>
          </View>
        ))}
      </View>
      <Body>{n.enables}</Body>
      <Label tone="ink">{n.withdraw}</Label>
      <Label>{n.rights}</Label>
      <Label>{legal.grievance ? `Grievance contact: ${legal.grievance}` : 'Grievance contact: not set in this build (EXPO_PUBLIC_GRIEVANCE_CONTACT).'}</Label>
      {legal.privacyPolicyUrl ? (
        <TextButton label="Read the privacy policy" onPress={() => void Linking.openURL(legal.privacyPolicyUrl!)} />
      ) : (
        <Label>Privacy policy: not set in this build (EXPO_PUBLIC_PRIVACY_POLICY_URL).</Label>
      )}
      <Label>{`Notice version ${n.version}`}</Label>
      {onAgree && agreeLabel ? <PrimaryButton label={agreeLabel} busy={busy} onPress={onAgree} /> : null}
    </View>
  );
}
