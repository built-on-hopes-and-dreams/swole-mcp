import { useState } from 'react';
import { router } from 'expo-router';
import { CommandError } from '@swole/shared';
import { signOut } from '../../../auth/session';
import { useProfile, useUpdateProfile } from '../../../features/profile/data';
import { BasicsFields, useBasicsForm } from '../../../features/profile/forms';
import { PrimaryButton } from '../../../ui/Button';
import { Masthead } from '../../../ui/Masthead';
import { Screen } from '../../../ui/Screen';
import { StepHeader } from '../../../ui/StepHeader';
import { Body } from '../../../ui/Text';
import { TextButton } from '../../../ui/TextButton';

/**
 * Step 1. Saving here *waits* for the server (the one exception to optimistic saves): only the
 * server can say a username is free, and once saved it is permanent. set_username is a server-only
 * command (engine.online): a taken name comes back as a `conflict` whose reason is `taken`.
 */
export default function Basics() {
  const { me, profile } = useProfile();
  const form = useBasicsForm(profile);
  const update = useUpdateProfile();
  const [error, setError] = useState<string | null>(null);

  const next = async () => {
    form.touch();
    if (!form.valid) return;
    setError(null);
    try {
      await update.mutateAsync({ patch: form.patch });
      router.push('/onboarding/units');
    } catch (e) {
      setError(e instanceof CommandError && e.code === 'conflict' && e.detail.reason === 'taken' ? 'That username was just taken. Try another.' : e instanceof Error ? e.message : 'Could not save');
    }
  };

  return (
    <Screen footer={<PrimaryButton label="Next" busy={update.isPending} disabled={!form.valid} onPress={next} />}>
      <Masthead right={<TextButton label="Not you? Sign out" tone="muted" onPress={signOut} />} />
      <StepHeader step={1} total={3} kicker="Basics" title="Who's lifting?" lede="Your handle is permanent. Everything else you can change later." />
      <BasicsFields form={form} email={me.email} />
      {error ? <Body tone="danger" style={{ marginTop: 16 }} accessibilityLiveRegion="polite">{error}</Body> : null}
    </Screen>
  );
}
