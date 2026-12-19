import '../lib/query-runtime';
import { useEffect } from 'react';
import { Stack } from 'expo-router';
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
import { deleteForgotten } from '../data/forget';
import { openAccounts } from '../data/open';

/**
 * Auth gate = two guards derived from one piece of state. The session is read synchronously from
 * the keystore, so a returning user lands in the app on the first frame; server verdicts
 * (refresh failure, API 401) flip `user` to null and the guard redirects.
 */
function RootNavigator() {
  const signedIn = useSession((s) => s.user !== null);
  const t = useTheme();
  return (
    <Stack screenOptions={{ headerShown: false, animation: 'fade', contentStyle: { backgroundColor: t.colors.canvas } }}>
      <Stack.Protected guard={signedIn} redirectTo="sign-in">
        <Stack.Screen name="(app)" />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn} redirectTo="(app)">
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  // A deleted account's files whose deletion didn't finish (the app closed first) go now.
  useEffect(() => void deleteForgotten(openAccounts()), []);
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <ThemeProvider>
          <StatusBar style="light" />
          <BlurOutside>
            <FloatHost>
              <PickerHost>
                <DialogHost>
                  <KeypadHost>
                    <RootNavigator />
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
