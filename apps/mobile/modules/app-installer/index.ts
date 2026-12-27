import { requireNativeModule } from 'expo';
import { Platform } from 'react-native';

type AppInstallerModule = {
  /**
   * Hands a downloaded APK of this app to Android, which asks the user (and, the first time, whether Swole may install
   * apps). A file whose SHA-256 isn't `sha256` never gets that far. When it installs, Android ends this app, so the
   * promise only ever says why it did not: it rejects with one of `InstallRefusal` as its code. Call it with the app in front.
   */
  install(path: string, sha256: string): Promise<void>;
};
export type InstallRefusal = 'ERR_DAMAGED' | 'ERR_CANCELLED' | 'ERR_NOT_ALLOWED' | 'ERR_NO_ROOM' | 'ERR_NOT_THIS_APP' | 'ERR_INSTALL';

/** Installs a new build of the app over this one (android/…/AppInstallerModule.kt, ADR 0086). Null on iOS, where only the App Store may. */
export const AppInstaller = Platform.OS === 'android' ? requireNativeModule<AppInstallerModule>('AppInstaller') : null;
