import { requireNativeModule } from 'expo';
import { Platform } from 'react-native';

type SystemBarsModule = {
  /** Dark icons, for a light page, or light ones for a dark page: the clock at the top and the buttons at the bottom. */
  setDarkIcons(dark: boolean): void;
};

/**
 * The icons of Android's status and navigation bars (android/…/SystemBarsModule.kt), set by the theme (ADR 0075).
 * Null on iOS, where the status bar follows expo-status-bar and there is no other bar.
 */
export const SystemBars = Platform.OS === 'android' ? requireNativeModule<SystemBarsModule>('SystemBars') : null;
