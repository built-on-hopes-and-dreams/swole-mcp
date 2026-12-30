import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useCameraPermissions } from 'expo-camera';
import { useTheme } from '../theme/ThemeProvider';
import { GhostButton } from './Button';
import { Body } from './Text';

/** What the camera is for, with the way to allow it, until it is allowed; then `children`. */
export function CameraGate({ why, children }: { why: string; children: ReactNode }) {
  const t = useTheme();
  const [permission, ask] = useCameraPermissions();
  if (!permission) return null;
  if (permission.granted) return children;
  return (
    <View style={{ gap: t.space.md }}>
      <Body>{why}</Body>
      {permission.canAskAgain ? <GhostButton label="Allow camera" tone="accent" solid onPress={() => void ask()} /> : <Body tone="muted">Turn the camera on for Swole in your phone's settings.</Body>}
    </View>
  );
}
