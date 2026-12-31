/**
 * A new Android build, from its release to Android's installer (ADR 0086), RN-free: downloaded inside the app, checked, handed
 * over. `phoneInstaller.ts` wires it to the phone. A file that is whole is kept, so a No to Android's question costs no second download.
 */
import type { AppRelease } from '@swole/shared';
import { createStore } from 'zustand/vanilla';

export type InstallState =
  | { step: 'idle' }
  | { step: 'downloading'; progress: number }
  /** With Android: it is asking the user, or putting the build in place. */
  | { step: 'installing' }
  | { step: 'failed'; why: string };

export interface InstallerDeps {
  /** The release's file on the phone once it is whole: its path. Rejects when it can't be had, with the code ERR_NO_ROOM when the phone has no room for it. */
  download: (r: AppRelease, onProgress: (p: number) => void) => Promise<string>;
  /** Resolves once the app is in front: Android shows its question over an app on the screen, and drops it otherwise. */
  inFront: () => Promise<void>;
  /** Rejects with a `code` (modules/app-installer) when Android did not install it. */
  install: (path: string, sha256: string) => Promise<void>;
  /** Throws away what was downloaded. */
  clear: () => Promise<void>;
  /** Nothing may end the app now: a workout is running. */
  busy: () => boolean;
  /** Whether a build failed to install here (null: it is being tried): an app that can't get it isn't held for it. */
  stuck: (build: number | null) => void;
}

const WHY: Record<string, string> = {
  ERR_DAMAGED: 'The download was damaged. Try again.',
  ERR_NO_ROOM: 'There is not enough free space on this phone.',
  ERR_NOT_ALLOWED: 'Swole may not install apps on this phone. You can allow it in Android\'s settings, under Install unknown apps.',
  ERR_NOT_THIS_APP: "Android can't put this version over the one you have.",
};

export function createInstaller(deps: InstallerDeps) {
  const store = createStore<InstallState>(() => ({ step: 'idle' }));
  const set = (s: InstallState) => store.setState(s, true);
  const failed = (r: AppRelease, why: string) => {
    set({ step: 'failed', why });
    deps.stuck(r.build);
  };

  const start = async (r: AppRelease): Promise<void> => {
    const { step } = store.getState();
    if (step === 'downloading' || step === 'installing') return;
    deps.stuck(null);
    set({ step: 'downloading', progress: 0 });
    let path: string;
    try {
      path = await deps.download(r, (progress) => set({ step: 'downloading', progress }));
    } catch (e) {
      console.warn('[updates] the new build could not be downloaded', e);
      return failed(r, WHY[(e as { code?: string }).code ?? ''] ?? 'The download stopped. Check your connection and try again.');
    }
    await deps.inFront();
    // Started while it came down: the file waits, and the button says so.
    if (deps.busy()) return set({ step: 'idle' });
    set({ step: 'installing' });
    try {
      await deps.install(path, r.apk.sha256);
      set({ step: 'idle' });
    } catch (e) {
      const code = (e as { code?: string }).code ?? '';
      // The user said no: nothing went wrong.
      if (code === 'ERR_CANCELLED') return set({ step: 'idle' });
      console.warn('[updates] the new build was not installed', e);
      if (code === 'ERR_DAMAGED') await deps.clear();
      failed(r, WHY[code] ?? "Android couldn't install it. Try again.");
    }
  };
  return Object.assign(store, { start });
}
