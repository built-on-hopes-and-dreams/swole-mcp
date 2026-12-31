// Which native-only files the render tests swap for stubs in this folder. Shared by the
// require hook (register.mjs) and the ES module hook (loader.mjs), so both use one list.
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = (name) => fileURLToPath(new URL(`./${name}`, import.meta.url));

export const byPackage = { 'react-native': here('react-native.tsx'), 'react-native-reanimated': here('reanimated.tsx'), 'expo-router': here('expo-router.tsx'), 'react-native-svg': here('svg.tsx'), 'expo-image': here('expo-image.tsx'), 'expo-blur': here('native-parts.tsx'), 'react-native-gesture-handler': here('native-parts.tsx'), 'react-native-safe-area-context': here('native-parts.tsx'), 'react-native-worklets': here('native-parts.tsx'), 'react-native-keyboard-controller': here('native-parts.tsx'), 'expo-web-browser': here('browser.ts'), 'expo-linking': here('browser.ts') };

const bySuffix = [
  ['/src/theme/ThemeProvider.tsx', here('theme.tsx')],
  ['/src/ui/duration/DurationCell.tsx', here('duration-cell.tsx')],
  ['/src/ui/keypad/KeypadScrollView.tsx', here('keypad-scroll-view.tsx')],
  ['/src/lib/haptics.ts', here('haptics.ts')],
  ['/src/ui/TimeField.tsx', here('time-field.tsx')],
  ['/src/ui/dialog/DialogHost.tsx', here('dialog.tsx')],
  ['/src/ui/float/Tooltip.tsx', here('tooltip.ts')],
  ['/modules/workout-alert/index.ts', here('workout-alert.ts')],
  ['/modules/phone-clock/index.ts', here('phone-clock.ts')],
  ['/modules/keypad-field/index.ts', here('keypad-field.tsx')],
  ['/src/ui/Screen.tsx', here('screen.tsx')],
  ['/src/auth/session.ts', here('session.ts')],
  ['/src/user/UserScope.tsx', here('user-scope.tsx')],
  ['/src/lib/env.ts', here('env.ts')],
  ['/src/api/client.ts', here('api-client.ts')],
  ['/src/features/notifications/permission.ts', here('notification-permission.ts')],
  ['/src/features/muscles/MuscleBody.tsx', here('muscle-body.ts')],
  ['/src/features/media/MediaStrip.tsx', here('post-media.ts')],
  ['/src/features/media/hooks.ts', here('post-media.ts')],
  ['/src/features/profile/data.ts', here('profile-data.ts')],
];

/** The stub file for a resolved file path or file:// URL, or undefined. Windows paths use
 *  backslashes, so compare with forward slashes or no stub ever matches there. */
export function stubFor(resolved) {
  const path = resolved.replaceAll('\\', '/');
  for (const [suffix, file] of bySuffix) if (path.endsWith(suffix)) return file;
  return undefined;
}

export const toUrl = (file) => pathToFileURL(file).href;
