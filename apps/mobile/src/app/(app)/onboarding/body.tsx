import { useState } from 'react';
import { router } from 'expo-router';
import { useProfile, useUpdateProfile } from '../../../features/profile/data';
import { BodyFields, useBodyForm } from '../../../features/profile/forms';
import { PrimaryButton } from '../../../ui/Button';
import { Masthead } from '../../../ui/Masthead';
import { Screen } from '../../../ui/Screen';
import { StepHeader } from '../../../ui/StepHeader';
import { Body } from '../../../ui/Text';
import { TextButton } from '../../../ui/TextButton';

/**
 * Step 3. Finishing waits for the server, then the profile gate (not this screen) swaps to the app
 * as soon as the cached /me has `onboardedAt`.
 */
export default function BodyStep() {
  const { profile, units } = useProfile();
  const form = useBodyForm(profile);
  const update = useUpdateProfile();
  const [error, setError] = useState<string | null>(null);

  const finish = async () => {
    form.submit();
    if (!form.valid) return;
    setError(null);
    try {
      await update.mutateAsync({ patch: { ...form.patch, completeOnboarding: true } });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save');
    }
  };

  return (
    <Screen footer={<PrimaryButton label="Start lifting" busy={update.isPending} onPress={finish} />}>
      <Masthead
        right={<TextButton label="Back" glyph="arrow.back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/onboarding/units'))} />}
      />
      <StepHeader step={3} total={3} kicker="Body" title="Starting point." lede="Your baseline for bodyweight lifts and progress charts." />
      <BodyFields form={form} units={units} />
      {error ? <Body tone="danger" style={{ marginTop: 16 }} accessibilityLiveRegion="polite">{error}</Body> : null}
    </Screen>
  );
}
