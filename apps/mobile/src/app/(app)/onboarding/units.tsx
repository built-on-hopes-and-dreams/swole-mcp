import { router } from 'expo-router';
import { useProfile, useUpdateProfile } from '../../../features/profile/data';
import { UnitsFields, useUnitsForm } from '../../../features/profile/forms';
import { PrimaryButton } from '../../../ui/Button';
import { Masthead } from '../../../ui/Masthead';
import { Screen } from '../../../ui/Screen';
import { StepHeader } from '../../../ui/StepHeader';
import { TextButton } from '../../../ui/TextButton';

/** Step 2. Saved optimistically: nothing here can be rejected that the client didn't validate. */
export default function Units() {
  const { profile } = useProfile();
  const form = useUnitsForm(profile);
  const update = useUpdateProfile();

  const next = () => {
    update.mutate({ patch: form.patch, optimistic: { units: form.prefs } });
    router.push('/onboarding/body');
  };

  return (
    <Screen footer={<PrimaryButton label="Next" onPress={next} />}>
      <Masthead
        right={<TextButton label="Back" glyph="arrow.back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/onboarding/basics'))} />}
      />
      <StepHeader
        step={2}
        total={3}
        kicker="Units"
        title="Your numbers."
        lede="Everything is stored precisely; this only changes how it's shown. Switch any time."
      />
      <UnitsFields form={form} />
    </Screen>
  );
}
