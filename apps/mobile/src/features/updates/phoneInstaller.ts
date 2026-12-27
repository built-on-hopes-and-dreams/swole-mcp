/** The installer on the phone: the build's file in the app's own cache, and Android's installer (modules/app-installer). */
import { Directory, File, Paths } from 'expo-file-system';
import { AppInstaller } from '../../../modules/app-installer';
import { createInstaller } from './installer';
import { updater } from './phone';

const folder = () => new Directory(Paths.cache, 'app-builds');

const clear = async () => {
  const f = folder();
  if (f.exists) f.delete();
};

export const installer = createInstaller({
  download: async (r, onProgress) => {
    const file = new File(folder(), `swole-${r.build}.apk`);
    if (file.exists && file.size === r.apk.size) return file.uri;
    // An older build's file, or part of this one.
    await clear();
    folder().create({ intermediates: true });
    const got = await File.createDownloadTask(r.apk.url, file, { onProgress: (p) => onProgress(Math.min(1, p.bytesWritten / r.apk.size)) }).downloadAsync();
    if (!got) throw new Error('The download was stopped');
    return got.uri;
  },
  install: (path, sha256) => {
    if (!AppInstaller) throw new Error('Only Android installs builds this way');
    return AppInstaller.install(path, sha256);
  },
  clear,
  busy: () => updater.getState().workout,
});

/** At the start: the file of a build that is installed by now goes. */
export const clearInstalled = () => clear().catch((e: unknown) => console.warn('[updates] an old build file stayed', e));
