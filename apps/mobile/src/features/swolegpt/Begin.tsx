import { useState } from 'react';
import { router } from 'expo-router';
import { View } from 'react-native';
import { AUDIENCE_LABELS, effectiveAudience } from '@swole/shared';
import { useTheme } from '../../theme/ThemeProvider';
import { NavRow } from '../../ui/NavRow';
import { SaveButton, useSave } from '../../ui/SaveButton';
import { Screen } from '../../ui/Screen';
import { Section } from '../../ui/Section';
import { CheckRow } from '../../ui/ToggleRow';
import { HealthDataGate } from '../lifestyle/HealthDataGate';
import { useConsent } from '../lifestyle/useConsent';
import { usePrivacy } from '../social/data';
import { AUDIENCE_GLYPHS } from '../social/present';
import { useSignIn } from './data';
import { zoneWords } from './words';

/** The start: what only they can do in SwoleGPT first, where they trained, and the sign-in. */
export function Begin({ zone, problem }: { zone: string; /** Why the last sign-in came to nothing. */ problem: string | null }) {
  const t = useTheme();
  const [finished, setFinished] = useState(false);
  const [opened, setOpened] = useState(false);
  const signIn = useSignIn();
  const go = useSave(finished && opened ? null : 'Tick both once they are done', () => signIn.mutateAsync(zone));
  const privacy = usePrivacy().data;
  const sees = privacy ? effectiveAudience(privacy.settings.audiences.workouts, { account: privacy.settings.account, minor: privacy.minor }) : null;
  const agreed = useConsent('health_data').current;
  return (
    <Screen title="SwoleGPT" footer={agreed ? <SaveButton save={{ ...go, why: go.why ?? problem }} label={signIn.isPending ? 'Reading your records' : 'Sign in to SwoleGPT'} busy={signIn.isPending} /> : undefined}>
      <HealthDataGate>
        <View style={{ gap: t.space.lg }}>
          <Section title="First, in SwoleGPT">
            <CheckRow label="Finish any workout still running" checked={finished} onToggle={() => setFinished(!finished)} />
            <CheckRow label="Open the app once while online" checked={opened} onToggle={() => setOpened(!opened)} />
          </Section>
          <Section title="Where you trained" about="SwoleGPT didn’t keep the time zone of a workout. The one you pick is used for all of them.">
            <NavRow glyph="globe" title={zoneWords(zone)} onPress={() => router.push({ pathname: '/profile/swolegpt/zone', params: { zone } })} />
          </Section>
          <Section title="Who will see these workouts">
            <NavRow glyph={sees ? AUDIENCE_GLYPHS[sees] : 'friends'} title={sees ? AUDIENCE_LABELS[sees] : 'Your privacy settings'} onPress={() => router.push('/social/privacy')} />
          </Section>
        </View>
      </HealthDataGate>
    </Screen>
  );
}
