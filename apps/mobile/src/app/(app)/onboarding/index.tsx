import { onboardingStep } from '@swole/shared';
import { useProfile } from '../../../features/profile/data';
import Basics from './basics';
import BodyStep from './body';
import Units from './units';

/**
 * Resume where the saved data says the user is (the step is derived, never stored). Renders that
 * step right here instead of `<Redirect>`: a redirect draws nothing for a frame and then animates
 * a second screen in, which a new account saw as a blank screen straight after signing in.
 */
export default function OnboardingEntry() {
  const { profile } = useProfile();
  const step = onboardingStep(profile);
  if (step === 'units') return <Units />;
  if (step === 'body') return <BodyStep />;
  return <Basics />;
}
