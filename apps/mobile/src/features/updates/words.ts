import type { AppRelease } from '@swole/shared';
import type { InstallState } from './installer';
import type { Bar, Offer, UpdatesState } from './updater';

/** A build's file in megabytes, as phones count them. */
export const sizeText = (bytes: number) => `${Math.max(1, Math.round(bytes / 1_000_000))} MB`;

export function barWords(b: Bar): { title: string; label?: string; button?: string } {
  switch (b.kind) {
    case 'restart':
      return { title: 'Update ready', label: 'Restart to use it', button: 'Restart' };
    case 'downloading':
      return { title: 'Getting an update' };
    case 'install':
      return { title: 'New version of Swole', label: `Build ${b.release.build} · ${sizeText(b.release.apk.size)}`, button: 'View' };
    case 'updated':
      return { title: 'Swole is updated', label: "See what's new", button: 'View' };
  }
}

/** The page's own line on where this app stands. */
export function stateWords(offer: Offer | null, s: Pick<UpdatesState, 'checking' | 'checkFailed' | 'checkedAt'>): string {
  if (offer?.kind === 'restart') return 'Update ready';
  if (offer?.kind === 'downloading') return `Getting an update, ${Math.round(offer.progress * 100)}%`;
  if (offer?.kind === 'install') return `Build ${offer.release.build} is out`;
  if (s.checking) return 'Looking for updates';
  if (s.checkFailed) return "Couldn't look for updates";
  return s.checkedAt === null ? 'Not checked yet' : 'Up to date';
}

/** The one button for an offer. During a workout both wait: a restart or an install would cut into it. */
export function actionOf(offer: Offer | null, workout: boolean, install: InstallState = { step: 'idle' }): { label: string; off: boolean } {
  if (!offer) return { label: 'Check for updates', off: false };
  if (offer.kind === 'downloading') return { label: 'Getting the update', off: true };
  if (offer.kind === 'install' && install.step === 'downloading') return { label: `Downloading, ${Math.round(install.progress * 100)}%`, off: true };
  if (offer.kind === 'install' && install.step === 'installing') return { label: 'Installing', off: true };
  if (workout) return { label: 'After this workout', off: true };
  if (offer.kind === 'restart') return { label: 'Restart', off: false };
  return { label: install.step === 'failed' ? 'Try again' : `Install, ${sizeText(offer.release.apk.size)}`, off: false };
}

export const versionText = (version: string, build: number) => `${version} (${build})`;
export const releaseVersion = (r: AppRelease) => versionText(r.version, r.build);

/** "2026-12-27" as the phone writes dates. */
export const dayText = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
