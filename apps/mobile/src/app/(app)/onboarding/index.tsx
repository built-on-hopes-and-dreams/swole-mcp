import { Redirect } from 'expo-router';
import { onboardingStep } from '@swole/shared';
import { useProfile } from '../../../features/profile/data';

/** Resume where the saved data says the user is — the step is derived, never stored. */
export default function OnboardingEntry() {
  const { profile } = useProfile();
  const step = onboardingStep(profile);
  return <Redirect href={step === 'units' ? '/onboarding/units' : step === 'body' ? '/onboarding/body' : '/onboarding/basics'} />;
}
