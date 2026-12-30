import { View } from 'react-native';
import { ConsentNotice } from '../features/health/ConsentNotice';
import { useTheme } from '../theme/ThemeProvider';
import { Screen } from '../ui/Screen';
import { Body } from '../ui/Text';

/**
 * Why Swole reads and writes health data (lifestyle 2.8: the permission rationale Health Connect
 * requires). Health Connect opens it from its permission sheet's privacy link and from its settings;
 * it is the same notice the user agrees to when linking, without the button, and the privacy policy.
 */
export default function HealthPrivacy() {
  const t = useTheme();
  return (
    <Screen title="Your health data in Swole">
      <View style={{ gap: t.space.lg }}>
        <ConsentNotice purpose="health_connect" />
        <Body tone="muted">Never sold, and never used for ads.</Body>
      </View>
    </Screen>
  );
}
