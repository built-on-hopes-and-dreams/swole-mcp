import { router } from 'expo-router';
import { View } from 'react-native';
import { ConsentNotice } from '../features/health/ConsentNotice';
import { useTheme } from '../theme/ThemeProvider';
import { PageHeader } from '../ui/PageHeader';
import { Screen } from '../ui/Screen';
import { TextButton } from '../ui/TextButton';
import { Body } from '../ui/Text';

/**
 * Why Swole reads and writes health data (lifestyle 2.8: the permission rationale Health Connect
 * requires). Health Connect opens it from its permission sheet's privacy link and from its settings;
 * it is the same notice the user agrees to when linking, without the button, and the privacy policy.
 */
export default function HealthPrivacy() {
  const t = useTheme();
  return (
    <Screen>
      <PageHeader eyebrow="Privacy" title="Your health data in Swole" sub="What Swole reads and writes, why, and how to stop it." />
      <View style={{ gap: t.space.lg }}>
        <ConsentNotice purpose="health_connect" />
        <Body tone="muted">Swole never sells health data, never uses it for ads and shares it only with the agents you connect and allow.</Body>
        <TextButton label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      </View>
    </Screen>
  );
}
