import { useEffect } from 'react';
import { Stack, router, useRootNavigationState } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { StatusBar } from 'expo-status-bar';
import { useSession } from '../auth/session';
import { ThemeProvider, useTheme } from '../theme/ThemeProvider';
import { DialogHost } from '../ui/dialog/DialogHost';
import { BlurOutside } from '../ui/focus/BlurOutside';
import { KeypadHost } from '../ui/keypad/Keypad';
import { NoticeHost } from '../ui/notice/NoticeHost';
import { PickerHost } from '../ui/picker/PickerHost';
import { FloatHost } from '../ui/float/FloatHost';
import { clearInstalled } from '../features/updates/phoneInstaller';
import { UpdateGate } from '../features/updates/UpdateGate';
import { deleteDeletedAccounts, deviceCatalog } from '../data/open';
import { HealthIntent } from '../../modules/health-intent';
import { SystemBars } from '../../modules/system-bars';

/**
 * Auth gate = two guards derived from one piece of state. The session is read synchronously from
 * the keystore, so a returning user lands in the app on the first frame; server verdicts
 * (the sign-in server ending the session) flip `user` to null and the guard redirects.
 */
function RootNavigator() {
  const signedIn = useSession((s) => s.user !== null);
  const t = useTheme();
  useHealthPrivacyIntent();
  return (
    <Stack screenOptions={{ headerShown: false, animation: 'fade', contentStyle: { backgroundColor: t.colors.canvas } }}>
      <Stack.Protected guard={signedIn} redirectTo="sign-in">
        <Stack.Screen name="(app)" />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn} redirectTo="(app)">
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
      {/* Reachable signed in or out: Health Connect links here from its permission sheet and settings. */}
      <Stack.Screen name="health-privacy" />
    </Stack>
  );
}

/** Health Connect's "privacy policy" link opens the app with an intent, not a URL: show what Swole does with health data. */
function useHealthPrivacyIntent() {
  const ready = !!useRootNavigationState()?.key;
  useEffect(() => {
    if (!ready || !HealthIntent) return;
    const open = () => router.push('/health-privacy');
    if (HealthIntent.takeLaunchAction()) open();
    const sub = HealthIntent.addListener('onHealthIntent', open);
    return () => sub.remove();
  }, [ready]);
}

/** The phone's own icons over and under the app, readable on the theme's page. */
function Bars() {
  const { scheme } = useTheme();
  useEffect(() => {
    SystemBars?.setDarkIcons(scheme === 'light');
  }, [scheme]);
  // On Android expo-status-bar would set the same icons a second way, which doesn't work there.
  return SystemBars ? null : <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />;
}

export default function RootLayout() {
  useEffect(() => {
    void clearInstalled();
    // The device catalogue is made now, before anyone signs in (first launch, a new layout); a failure
    // shows when the signed-in area opens the user's data, which tries again.
    deviceCatalog.ready().catch((e: unknown) => console.warn('[catalogue] making the device catalogue failed', e));
    // A deleted account's files whose deletion didn't finish (the app closed first) go now, and a
    // deleted account still signed in signs out. What can't go yet is tried again at the next launch.
    deleteDeletedAccounts().catch((e: unknown) => console.warn("[user data] deleting a deleted account's data failed", e));
  }, []);
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <ThemeProvider>
          <Bars />
          <BlurOutside>
            <FloatHost>
              <PickerHost>
                <DialogHost>
                  <KeypadHost>
                    <UpdateGate>
                      <RootNavigator />
                    </UpdateGate>
                  </KeypadHost>
                  <NoticeHost />
                </DialogHost>
              </PickerHost>
            </FloatHost>
          </BlurOutside>
        </ThemeProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
