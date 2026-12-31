/** The installer on the phone: the build's file in the app's own cache, and Android's installer (modules/app-installer). */
import { AppState } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import { AppInstaller } from '../../../modules/app-installer';
import { createInstaller } from './installer';
import { buildNumber, updater } from './phone';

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
    // The file, and the copy Android makes of it to install: said before a long download that would end in the middle.
    if (Paths.availableDiskSpace < 2 * r.apk.size) throw Object.assign(new Error(`${Paths.availableDiskSpace} bytes free for a build of ${r.apk.size}`), { code: 'ERR_NO_ROOM' });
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
  inFront: () =>
    new Promise((resolve) => {
      if (AppState.currentState === 'active') return resolve();
      const sub = AppState.addEventListener('change', (s) => {
        if (s !== 'active') return;
        sub.remove();
        resolve();
      });
    }),
  stuck: updater.setStuck,
});

/** At the start: the files of builds that are installed by now go. One still to be installed is kept. */
export function clearInstalled() {
  try {
    const f = folder();
    if (!f.exists) return;
    for (const file of f.list()) if (!(Number(file.name.match(/^swole-(\d+)\.apk$/)?.[1]) > buildNumber())) file.delete();
  } catch (e) {
    console.warn('[updates] an old build file stayed', e);
  }
}
