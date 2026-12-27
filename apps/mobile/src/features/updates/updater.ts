/**
 * Updates of the app (ADR 0085), RN-free. Two kinds: an update of the app's own code, which it gets and restarts into
 * by itself (expo-updates), and a new Android build, which has to be installed (`latest.json`, shared release.ts).
 *
 * This holds what is known and decides what shows: a bar on the tabs, or, for an app the server has moved on from, a
 * screen nothing gets past. `phone.ts` wires it to the phone.
 */
import type { AppRelease } from '@swole/shared';
import { createStore } from 'zustand/vanilla';

/** expo-updates' own state, as it reports it. */
export interface CodeUpdate {
  downloading: boolean;
  /** 0 to 1 while it downloads. */
  progress: number;
  /** Downloaded: the next start, or a restart now, runs it. */
  ready: boolean;
}

export interface UpdatesState {
  code: CodeUpdate;
  /** A newer Android build than this one, null when there is none that is known. */
  build: AppRelease | null;
  /** The server answered that this app is too old for it (426). */
  outdated: boolean;
  online: boolean;
  /** A workout is running: nothing interrupts it. */
  workout: boolean;
  checking: boolean;
  /** When the last look for updates got an answer, and whether the newest one did not. */
  checkedAt: number | null;
  checkFailed: boolean;
  /** Closed by the user until the app starts again: `ready`, or a build by its number. */
  closed: readonly string[];
  /** A build that would not install on this phone, by its number: it holds nobody. */
  stuck: number | null;
  /** This app started with news the user hasn't seen (its first start after an update). */
  updated: boolean;
}

export interface UpdaterDeps {
  /** Looks for an update of the code and, when there is one, downloads it. Its progress comes through `setCode`. */
  fetchCode: () => Promise<void>;
  /** The newest build's release, null when none was made yet. */
  fetchRelease: () => Promise<AppRelease | null>;
  /** This app's Android build. */
  build: number;
  now: () => number;
}

/** Coming back to the app looks again after this long; an open app looks this often. */
export const LOOK_AGAIN_MS = 15 * 60_000;
/** An app the server is too new for looks this often, since its update is on its way; so does one whose last look failed. */
export const LOOK_AGAIN_SOON_MS = 60_000;

export function createUpdater(deps: UpdaterDeps) {
  const store = createStore<UpdatesState>(() => ({
    code: { downloading: false, progress: 0, ready: false },
    build: null,
    outdated: false,
    online: true,
    workout: false,
    checking: false,
    checkedAt: null,
    checkFailed: false,
    closed: [],
    stuck: null,
    updated: false,
  }));
  let looking: Promise<void> | null = null;
  let lookedAt: number | null = null;

  /** Looks for both kinds. Either one failing leaves what was known; two looks at once are one. */
  const look = (): Promise<void> =>
    (looking ??= (async () => {
      lookedAt = deps.now();
      store.setState({ checking: true });
      const [code, release] = await Promise.allSettled([deps.fetchCode(), deps.fetchRelease()]);
      const failed = code.status === 'rejected' || release.status === 'rejected';
      store.setState((s) => ({
        checking: false,
        checkFailed: failed,
        checkedAt: failed ? s.checkedAt : deps.now(),
        build: release.status === 'rejected' ? s.build : release.value && release.value.build > deps.build ? release.value : null,
      }));
    })().finally(() => {
      looking = null;
    }));

  /** Looks when there is a connection and the last look is long enough ago. */
  const lookIfDue = () => {
    const { online, outdated, checkFailed } = store.getState();
    if (!online) return Promise.resolve();
    const wait = outdated || checkFailed ? LOOK_AGAIN_SOON_MS : LOOK_AGAIN_MS;
    return lookedAt === null || deps.now() - lookedAt >= wait ? look() : Promise.resolve();
  };

  return Object.assign(store, {
    look,
    lookIfDue,
    setCode: (code: CodeUpdate) => store.setState({ code }),
    /** Back online after a look that failed: that one is made up for at once. */
    setOnline: (online: boolean) => {
      const back = online && !store.getState().online && store.getState().checkFailed;
      store.setState({ online });
      return back ? look() : lookIfDue();
    },
    setWorkout: (workout: boolean) => store.setState({ workout }),
    setStuck: (stuck: number | null) => store.setState({ stuck }),
    setUpdated: (updated: boolean) => store.setState({ updated }),
    /** The server said this app is too old: look at once, whatever the last look said. */
    setOutdated: () => {
      if (store.getState().outdated) return;
      store.setState({ outdated: true });
      void look();
    },
    close: (what: string) => store.setState((s) => (s.closed.includes(what) ? s : { closed: [...s.closed, what] })),
  });
}
export type Updater = ReturnType<typeof createUpdater>;

/** What there is to do about an update now, whichever screen says it. A code update goes first: it is one restart. */
export type Offer = { kind: 'restart' } | { kind: 'downloading'; progress: number } | { kind: 'install'; release: AppRelease };

export function offerOf(s: Pick<UpdatesState, 'code' | 'build'>): Offer | null {
  if (s.code.ready) return { kind: 'restart' };
  if (s.code.downloading) return { kind: 'downloading', progress: s.code.progress };
  return s.build ? { kind: 'install', release: s.build } : null;
}

/**
 * The offer that holds the app at the update screen, or null when the app goes on (ADR 0085). All of these have to be true: the
 * server itself said this app is too old, there is an update to get that can help, the phone can get it, and no workout is
 * running. A build that just failed to install is no way out, so it holds nobody either. A server that is asleep, slow or in trouble, and a phone with no connection, never hold anyone: the app works without them.
 */
export function heldBy(s: UpdatesState, protocol: number): Offer | null {
  if (!s.outdated || s.workout) return null;
  const offer = offerOf(s);
  if (!offer || offer.kind === 'restart') return offer;
  if (!s.online) return null;
  if (offer.kind === 'downloading') return offer;
  return offer.release.protocol > protocol && offer.release.build !== s.stuck ? offer : null;
}

/** What the bar over the tabs says: an update to get, or that the app was just updated. Never during a workout, nor what the user closed. */
export type Bar = Offer | { kind: 'updated' };

export function barOf(s: UpdatesState): Bar | null {
  if (s.workout) return null;
  const offer = offerOf(s);
  if (offer && !s.closed.includes(closeKey(offer))) return offer;
  return s.updated && !offer ? { kind: 'updated' } : null;
}

/** How a closed bar is remembered: each build on its own, so a newer one shows again. */
export const closeKey = (b: Bar) => (b.kind === 'install' ? `build-${b.release.build}` : b.kind === 'downloading' ? 'restart' : b.kind);
