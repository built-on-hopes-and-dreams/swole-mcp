import { useState } from 'react';
import { router } from 'expo-router';
import { useFinishOnboarding, useProfile } from '../../../features/profile/data';
import { saveFailure } from '../../../features/sync/refusals';
import { BodyFields, useBodyForm } from '../../../features/profile/forms';
import { PrimaryButton } from '../../../ui/Button';
import { Masthead } from '../../../ui/Masthead';
import { Screen } from '../../../ui/Screen';
import { StepHeader } from '../../../ui/StepHeader';
import { Body } from '../../../ui/Text';
import { TextButton } from '../../../ui/TextButton';

/**
 * Step 3. Finishing waits for the server (useFinishOnboarding), then the profile gate (not this
 * screen) swaps to the app; until then this screen stays, with what was typed and why it failed.
 */
export default function BodyStep() {
  const { profile, units } = useProfile();
  const form = useBodyForm(profile);
  const finishing = useFinishOnboarding();
  const [error, setError] = useState<string | null>(null);

  const finish = async () => {
    form.submit();
    if (!form.valid) return;
    setError(null);
    try {
      await finishing.mutateAsync(form.patch);
    } catch (e) {
      setError(saveFailure(e));
    }
  };

  return (
    <Screen footer={<PrimaryButton label="Start lifting" busy={finishing.isPending} onPress={finish} />}>
      <Masthead
        right={<TextButton label="Back" glyph="arrow.back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/onboarding/units'))} />}
      />
      <StepHeader step={3} total={3} kicker="Body" title="Starting point." lede="Your baseline for bodyweight lifts and progress charts." />
      <BodyFields form={form} units={units} />
      {error ? <Body tone="danger" style={{ marginTop: 16 }} accessibilityLiveRegion="polite">{error}</Body> : null}
    </Screen>
  );
}
