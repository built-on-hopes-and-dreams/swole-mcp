import { Linking, View } from 'react-native';
import { CONSENT_NOTICES, CONSENT_RIGHTS, type ConsentPurpose } from '@swole/shared';
import { legalContacts } from '../../lib/env';
import { useTheme } from '../../theme/ThemeProvider';
import { PrimaryButton } from '../../ui/Button';
import { useDialog } from '../../ui/dialog/DialogHost';
import { TextButton } from '../../ui/TextButton';
import { GroupRow } from '../../ui/FormGroup';
import { NavRow } from '../../ui/NavRow';
import { Section } from '../../ui/Section';
import { Body, Display, Label } from '../../ui/Text';

/**
 * A DPDP consent notice (lifestyle X-7, 2.12; ADR 0092): what is kept and what for, a line on who sees it and where to
 * stop, and, when asked for, one button that records the consent (`give_consent` with the notice's version). Withdrawing and the
 * user's rights are one tap away. The text is the shared notice, so the version agreed to is the text shown.
 */
export function ConsentNotice({ purpose, agreeLabel, busy, onAgree }: { purpose: ConsentPurpose; agreeLabel?: string; busy?: boolean; onAgree?: () => void }) {
  const t = useTheme();
  const dialog = useDialog();
  const n = CONSENT_NOTICES[purpose];
  return (
    <View style={{ gap: t.space.md }}>
      <Section title={n.title}>
        {n.items.map((i) => (
          <GroupRow key={i.data}>
            <Body weight="500">{i.data}</Body>
            <Label>{i.purpose}</Label>
          </GroupRow>
        ))}
        <NavRow glyph="shield" title="Your rights" onPress={() => dialog.sheet(() => <Rights purpose={purpose} />)} />
      </Section>
      <Label style={{ paddingHorizontal: t.space.md }}>{n.note}</Label>
      {onAgree && agreeLabel ? <PrimaryButton label={agreeLabel} busy={busy} onPress={onAgree} /> : null}
    </View>
  );
}

/** Withdrawing, the rights under the Act, and who to write to once this build names them (docs/features/your-data.md). */
function Rights({ purpose }: { purpose: ConsentPurpose }) {
  const t = useTheme();
  const legal = legalContacts();
  return (
    <View style={{ gap: t.space.md }}>
      <Display size={t.type.title}>Your rights</Display>
      <View style={{ gap: t.space.xxs }}>
        <Body weight="700">If you stop</Body>
        <Body>{CONSENT_NOTICES[purpose].withdraw}</Body>
      </View>
      {CONSENT_RIGHTS.map((r) => (
        <Body key={r}>{r}</Body>
      ))}
      {legal.grievance ? <Body>{`Questions, complaints, or naming someone to act for you: ${legal.grievance}`}</Body> : null}
      {legal.privacyPolicyUrl ? <TextButton label="Privacy policy" onPress={() => void Linking.openURL(legal.privacyPolicyUrl!)} /> : null}
    </View>
  );
}
