import { useState } from 'react';
import { router } from 'expo-router';
import { signOut } from '../../../auth/session';
import { useProfile, useUpdateProfile } from '../../../features/profile/data';
import { basicsSaveFailure } from '../../../features/profile/basicsSave';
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
 * command (engine.online): a taken name comes back as a `conflict` whose reason is `taken`; one saved
 * but not on the phone yet is locked, and Next saves the rest.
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
      const f = basicsSaveFailure(e);
      if (f.keepName) form.keepName();
      setError(f.message);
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
