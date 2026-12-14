import type { Downloader } from './download';

/**
 * Model file storage on the phone.
 *
 * NOT BUILT YET: this is react-native-executorch's resumable `download` / `getResourceCachePath`
 * (on react-native-blob-util), waiting for the user's yes to add those packages. Until then there
 * is no downloader, and the settings line says the search models aren't in this build.
 */
export const nativeDownloader: Downloader | null = null;
