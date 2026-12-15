import RNBlobUtil from 'react-native-blob-util';
import { download, getResourceCachePath, setTelemetryEnabled } from 'react-native-executorch';
import type { Downloader } from './download';

// react-native-executorch posts an anonymous event (model name, country) to Software Mansion per
// download unless turned off; Swole turns it off. The library still sends one HEAD request for the
// repo's config.json to huggingface.co, the host the files come from, which counts the download there.
setTelemetryEnabled(false);

/** Where a model file lives on the phone once downloaded (the library's own cache path). */
export const localPath = (url: string): string => getResourceCachePath(url);

/**
 * Model file storage on the phone: react-native-executorch's resumable `download` (on
 * react-native-blob-util). A stopped download keeps its `.partial` file and the next call resumes it.
 */
export const nativeDownloader: Downloader | null = {
  isDownloaded: (url) => RNBlobUtil.fs.exists(localPath(url)),
  download: async (url, { onProgress, signal }) => {
    await download(url, { onProgress, signal });
  },
  remove: async (url) => {
    const path = localPath(url);
    // The file and what the library keeps while a download is under way.
    await Promise.all([path, `${path}.partial`, `${path}.chunk`].map((p) => RNBlobUtil.fs.unlink(p).catch(() => {})));
  },
};
