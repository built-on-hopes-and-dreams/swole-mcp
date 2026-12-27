/**
 * The updater on the phone: expo-updates, the release beside each Android build, the connection and the app coming to
 * the front. Mounted once at the root (`UpdatesHost`); features and screens read `updater`.
 */
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import * as Application from 'expo-application';
import Storage from 'expo-sqlite/kv-store';
import { onlineManager } from '@tanstack/react-query';
import { SYNC_PROTOCOL, appReleaseSchema, type AppRelease } from '@swole/shared';
import * as Updates from 'expo-updates';
import { useSession } from '../../auth/session';
import { NO_ANSWER_MS } from '../../auth/verdict';
import { env } from '../../lib/env';
import { useTheme } from '../../theme/ThemeProvider';
import { LOOK_AGAIN_SOON_MS, createUpdater, heldBy } from './updater';
import { newestHere } from './whatsNew';

/** The Android version code, or iOS's build number: what the phone calls this build. */
export function buildNumber(): number {
  const n = Number(Application.nativeBuildVersion);
  if (!Number.isInteger(n) || n < 1) throw new Error(`The app has no build number (${Application.nativeBuildVersion})`);
  return n;
}

/** A code update, if there is one, onto the phone. A build made for development has none. */
async function fetchCode(): Promise<void> {
  if (!Updates.isEnabled || __DEV__) return;
  const found = await Updates.checkForUpdateAsync();
  if (found.isAvailable || found.isRollBackToEmbedded) await Updates.fetchUpdateAsync();
}

/** The newest Android build's release. Only Android's builds are given out this way. */
async function fetchRelease(): Promise<AppRelease | null> {
  if (Platform.OS !== 'android') return null;
  // The phone's HTTP client waits for ever on a connection that went quiet, and every later look would join this one.
  const quiet = new AbortController();
  const timer = setTimeout(() => quiet.abort(), NO_ANSWER_MS);
  try {
    const res = await fetch(env.releaseUrl, { headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' }, signal: quiet.signal });
    // No build has been released yet.
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`The release list answered ${res.status}`);
    return appReleaseSchema.parse(await res.json());
  } finally {
    clearTimeout(timer);
  }
}

export const updater = createUpdater({ fetchCode, fetchRelease, build: buildNumber(), now: Date.now });

/** The offer that holds the app at the update screen, for this app. */
export const held = () => heldBy(updater.getState(), SYNC_PROTOCOL);

const SEEN = 'updates.seen';
/** The news was looked at, or closed: this app's first start after an update is over. */
export function seenNews() {
  Storage.setItemSync(SEEN, String(newestHere()));
  updater.setUpdated(false);
}

/** Restarts into the downloaded update, over the theme's own page. */
export function useRestart(): () => Promise<void> {
  const t = useTheme();
  return () => Updates.reloadAsync({ reloadScreenOptions: { backgroundColor: t.colors.canvas, spinner: { enabled: true, color: t.colors.accent, size: 'medium' }, fade: true } });
}

/** Keeps the updater in step with the phone, and looks for updates: at the start, coming to the front, back online, and while the app stays open. */
export function UpdatesHost() {
  const { isDownloading, downloadProgress, isUpdatePending, isUpdateAvailable } = Updates.useUpdates();
  // One that didn't start last time stays on the phone as pending, but isn't available any more.
  const ready = isUpdatePending && isUpdateAvailable;
  useEffect(() => updater.setCode({ downloading: isDownloading, progress: downloadProgress ?? 0, ready }), [isDownloading, downloadProgress, ready]);
  useEffect(() => {
    const seen = Storage.getItemSync(SEEN);
    // Never kept: a phone new to Swole has no news to go back to; one that is signed in was just updated to the first app that keeps it.
    if (seen === null && !useSession.getState().user) seenNews();
    else updater.setUpdated(Number(seen ?? 0) < newestHere());

    const net = () => void updater.setOnline(onlineManager.isOnline());
    net();
    const stopNet = onlineManager.subscribe(net);
    const front = AppState.addEventListener('change', (s) => s === 'active' && void updater.lookIfDue());
    const timer = setInterval(() => AppState.currentState === 'active' && void updater.lookIfDue(), LOOK_AGAIN_SOON_MS);
    return () => {
      stopNet();
      front.remove();
      clearInterval(timer);
    };
  }, []);
  return null;
}
