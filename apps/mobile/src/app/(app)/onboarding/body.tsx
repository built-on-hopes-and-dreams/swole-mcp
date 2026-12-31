import { useState } from 'react';
import { router } from 'expo-router';
import { View } from 'react-native';
import { useFinishOnboarding, useProfile } from '../../../features/profile/data';
import { AboutYouFields, FirstMeasurementsFields, useAboutYouForm, useFirstMeasurementsForm } from '../../../features/profile/forms';
import { useTheme } from '../../../theme/ThemeProvider';
import { PrimaryButton } from '../../../ui/Button';
import { Masthead } from '../../../ui/Masthead';
import { Screen } from '../../../ui/Screen';
import { StepHeader } from '../../../ui/StepHeader';
import { Body } from '../../../ui/Text';
import { TextButton } from '../../../ui/TextButton';
import { failed } from '../../../ui/notice/notSaved';

/**
 * Step 3. Finishing waits for the server (useFinishOnboarding), then the profile gate (not this
 * screen) swaps to the app; until then this screen stays, with what was typed and why it failed.
 */
export default function BodyStep() {
  const t = useTheme();
  const { profile, units } = useProfile();
  const body = useFirstMeasurementsForm(profile);
  const you = useAboutYouForm(profile);
  const finishing = useFinishOnboarding();
  const [error, setError] = useState<string | null>(null);

  const finish = async () => {
    body.submit();
    you.submit();
    if (!body.values || !you.values) return;
    setError(null);
    try {
      await finishing.mutateAsync({ ...body.values, ...you.values });
    } catch (e) {
      setError(failed('finishing onboarding', e));
    }
  };

  return (
    <Screen footer={<PrimaryButton label="Start lifting" busy={finishing.isPending} onPress={finish} />}>
      <Masthead
        right={<TextButton label="Back" glyph="arrow.back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/onboarding/units'))} />}
      />
      <StepHeader step={3} total={3} kicker="Body" title="Starting point." />
      <View style={{ gap: t.space.lg }}>
        <FirstMeasurementsFields form={body} units={units} />
        <AboutYouFields form={you} />
      </View>
      {error ? <Body tone="danger" style={{ marginTop: 16 }} accessibilityLiveRegion="polite">{error}</Body> : null}
    </Screen>
  );
}
