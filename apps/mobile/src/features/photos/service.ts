/**
 * The phone's side of progress photos (lifestyle B-4, 2.4, 2.7, O-6 (b)): the user's photo key in
 * secure storage (expo-secure-store, per user), sealed files in the app's private documents folder
 * (react-native-blob-util; never the gallery, which no other app can then read), the upload queue run
 * on start, on every return to the foreground and again with a growing wait after a failure, the
 * optional biometric lock (expo-local-authentication), and sharing one photo on purpose through the
 * system share sheet (expo-sharing). The logic lives in crypto.ts, jpeg.ts, store.ts and queue.ts.
 */
import { AppState } from 'react-native';
import RNBlobUtil from 'react-native-blob-util';
import * as SecureStore from 'expo-secure-store';
import * as LocalAuthentication from 'expo-local-authentication';
import * as Sharing from 'expo-sharing';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { decode, encode } from 'base64-arraybuffer';
import { bytesToHex, hexToBytes } from '@noble/ciphers/utils.js';
import { PHOTOS, bodyPhotoPath } from '@swole/shared';
import { onSignOut } from '../../auth/session';
import { supabase } from '../../auth/supabase';
import { EngineStoppedError, type Engine } from '../../data/engine';
import { env } from '../../lib/env';
import { notices } from '../../ui/notice/notices';
import { SNACK_MS, snackbar } from '../../ui/snackbar/snackbar';
import { keyIdOf } from './crypto';
import { createPhotoQueue, PHOTO_BUCKET, refusedPhotoIds, settleRefusedRecords, type Http, type PhotoFiles, type PhotoQueue, type UploadItem } from './queue';
import { createPhotoDeletes, heldPhotoIds, type PhotoDeletes } from './deletes';
import { createPhotoLock } from './lock';
import { readPhoto, sweepPhotoFiles, type PhotoKey, type PhotoRead } from './store';

const STORAGE_URL = `${env.supabaseUrl}/storage/v1`;
/** Waits between upload retries after a failure, seconds: the last repeats. */
const RETRY_WAITS_S = [5, 30, 120, 600] as const;
/** Opened photos kept in memory as data URIs (a compare screen shows two, the timeline's tiles a screenful). */
const OPENED_PHOTOS = 24;
/** The one file a shared photo is written to: replaced by the next share (the app it went to may read it after the sheet closes). */
const SHARE_FILE = 'swole-progress-photo.jpg';

const bytes = (b64: string) => new Uint8Array(decode(b64));
const base64 = (u: Uint8Array) => encode(u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer);

// ── the key ───────────────────────────────────────────────────────────────────

const keyName = (owner: string) => `swole.photoKey.${owner}`;
const keys = new Map<string, PhotoKey | null>();

/** The user's photo key on this phone, or null (none made yet, or this phone hasn't had the phrase). */
export async function photoKey(owner: string): Promise<PhotoKey | null> {
  if (keys.has(owner)) return keys.get(owner)!;
  const hex = await SecureStore.getItemAsync(keyName(owner));
  const k = hex ? { key: hexToBytes(hex), keyId: keyIdOf(hexToBytes(hex)) } : null;
  keys.set(owner, k);
  return k;
}

/** Keeps the key (a new one after the phrase was saved, or one restored from the phrase). Only the user can read it, on this phone. */
export async function savePhotoKey(owner: string, key: Uint8Array): Promise<PhotoKey> {
  await SecureStore.setItemAsync(keyName(owner), bytesToHex(key), { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  const k = { key, keyId: keyIdOf(key) };
  keys.set(owner, k);
  keyFns.forEach((f) => f());
  return k;
}

const keyFns = new Set<() => void>();
/** Hears a key saved on this phone (the photos screen opens once the phrase is in). */
export function onPhotoKey(fn: () => void): () => void {
  keyFns.add(fn);
  return () => keyFns.delete(fn);
}

// ── files ─────────────────────────────────────────────────────────────────────

const dir = (owner: string) => `${RNBlobUtil.fs.dirs.DocumentDir}/body-photos/${owner}`;

export function photoFiles(owner: string): PhotoFiles {
  const file = (id: string) => `${dir(owner)}/${id}.sealed`;
  return {
    async read(id) {
      const f = file(id);
      return (await RNBlobUtil.fs.exists(f)) ? bytes(await RNBlobUtil.fs.readFile(f, 'base64')) : null;
    },
    async write(id, sealed) {
      if (!(await RNBlobUtil.fs.isDir(dir(owner)))) await RNBlobUtil.fs.mkdir(dir(owner));
      await RNBlobUtil.fs.writeFile(file(id), base64(sealed), 'base64');
    },
    async remove(id) {
      await RNBlobUtil.fs.unlink(file(id)).catch(() => {});
      opened.delete(id);
    },
    async list() {
      if (!(await RNBlobUtil.fs.isDir(dir(owner)))) return [];
      return (await RNBlobUtil.fs.ls(dir(owner))).filter((f) => f.endsWith('.sealed')).map((f) => f.slice(0, -'.sealed'.length));
    },
  };
}

// ── network ───────────────────────────────────────────────────────────────────

const http: Http = async (method, url, headers, body) => {
  const res = await fetch(url, { method, headers, body: body as BodyInit | undefined });
  return { status: res.status, header: (n) => res.headers.get(n), text: () => res.text() };
};

async function token(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

/** The sealed object from the private bucket (first-party sessions only; agents never can, 2.4). */
async function download(owner: string, id: string): Promise<Uint8Array | null> {
  const t = await token();
  if (!t) return null;
  const res = await fetch(`${STORAGE_URL}/object/authenticated/${PHOTO_BUCKET}/${bodyPhotoPath(owner, id)}`, { headers: { authorization: `Bearer ${t}` } });
  return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
}

// ── the queue ─────────────────────────────────────────────────────────────────

const queues = new WeakMap<Engine, PhotoQueue>();

const refusedNotice = (item: Pick<UploadItem, 'photoId' | 'at' | 'pose'>, reason: string) =>
  notices.show({ key: `photo:refused:${item.photoId}`, group: 'photos', title: 'A progress photo wasn’t kept', body: `Your ${item.pose} photo from ${item.at.slice(0, 10)} was removed: ${reason}` });

export function photoQueue(engine: Engine): PhotoQueue {
  let q = queues.get(engine);
  if (!q) {
    q = createPhotoQueue({
      owner: engine.owner,
      storageUrl: STORAGE_URL,
      token,
      http,
      files: photoFiles(engine.owner),
      drafts: engine.drafts,
      held: () => heldPhotoIds(engine.drafts),
      run: (name, input) => engine.run(name, input),
      refused: (item, reason) => refusedNotice(item, reason),
    });
    queues.set(engine, q);
  }
  return q;
}

const deleters = new WeakMap<Engine, PhotoDeletes>();

/** The user's held photo deletes (deleted with Undo). */
export function photoDeletes(engine: Engine): PhotoDeletes {
  let x = deleters.get(engine);
  if (!x) {
    x = createPhotoDeletes({
      drafts: engine.drafts,
      now: () => engine.now(),
      queue: photoQueue(engine),
      files: photoFiles(engine.owner),
      recorded: (id) => engine.read('body_photos', { id }, [], 1).length > 0,
      deleteRow: (id) => engine.run('delete_body_photo', { photoId: id }),
    });
    deleters.set(engine, x);
  }
  return x;
}

/**
 * Deletes a photo with Undo: it is hidden now and deleted once the snackbar's time has passed (the
 * snackbar closes first, so its Undo is never pressed after the delete ran).
 */
export function deletePhoto(engine: Engine, photoId: string, message: string): void {
  const deletes = photoDeletes(engine);
  deletes.hold(photoId, SNACK_MS);
  // Undo puts a photo still to upload back in line.
  snackbar.show({ message, undo: () => void (deletes.undo(photoId) && kickPhotoQueue(engine)), ttlMs: SNACK_MS });
  const seq = snackbar.getState().snack?.seq;
  setTimeout(() => {
    snackbar.dismiss(seq);
    void settle(engine);
  }, SNACK_MS);
}

/** Runs the held deletes that are due, then removes sealed copies of photos that are gone. */
async function settle(engine: Engine): Promise<void> {
  try {
    await photoDeletes(engine).settle();
    // Read at each file, so a photo taken meanwhile is kept.
    // A photo whose record the server refused keeps its copy while "Couldn't sync" lists it (Try again records it).
    const kept = (id: string) =>
      engine.read('body_photos', { id }, [], 1).length > 0 ||
      photoQueue(engine).pending().some((i) => i.photoId === id) ||
      photoDeletes(engine).held().some((h) => h.photoId === id) ||
      refusedPhotoIds(engine.rejected()).includes(id);
    await sweepPhotoFiles(photoFiles(engine.owner), kept);
  } catch (e) {
    notices.show({ key: 'photo:delete', group: 'photos', title: "A photo didn't delete", body: e instanceof Error ? e.message : String(e) });
  }
}

/** Runs the queue now, on each return to the foreground and after failures (growing waits). Returns stop. */
export function startPhotoQueue(engine: Engine): () => void {
  const q = photoQueue(engine);
  // Deletes held when the app last closed, and copies of photos deleted on another phone.
  void settle(engine);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let failures = 0;
  let stopped = false;
  const go = () => {
    if (stopped) return;
    if (timer) clearTimeout(timer);
    timer = null;
    void q.run().then(
      (r) => {
        if (stopped) return;
        failures = r === 'done' ? 0 : failures + 1;
        if (r === 'waiting') timer = setTimeout(go, RETRY_WAITS_S[Math.min(failures, RETRY_WAITS_S.length) - 1]! * 1000);
      },
      (e: unknown) => {
        // The user's data closed under the run (sign-out, ADR 0058): what is left waits for their next sign-in.
        if (!(e instanceof EngineStoppedError)) throw e;
      },
    );
  };
  kicks.set(engine, go);
  go();
  const sub = AppState.addEventListener('change', (s) => s === 'active' && go());
  // Records the server refused after this phone ran them arrive with a sync (and may wait from the last run).
  const refusals = () =>
    void settleRefusedRecords(
      { rejected: () => engine.rejected(), discard: (id) => engine.discard(id), recorded: (id) => engine.read('body_photos', { id }, [], 1).length > 0, drafts: engine.drafts, refused: refusedNotice },
      q,
    ).catch((e: unknown) => {
      if (stopped || e instanceof EngineStoppedError) return; // the user's data closed meanwhile: not this user's notice any more
      notices.show({ key: 'photo:refusals', group: 'photos', title: "A refused photo couldn't be removed", body: e instanceof Error ? e.message : String(e) });
    });
  refusals();
  const unRejected = engine.subscribe(['_rejected'], refusals);
  return () => {
    stopped = true;
    kicks.delete(engine);
    unRejected();
    sub.remove();
    if (timer) clearTimeout(timer);
  };
}

const kicks = new WeakMap<Engine, () => void>();
/** Starts an upload at once (a photo just taken). */
export const kickPhotoQueue = (engine: Engine) => kicks.get(engine)?.();

// ── taking and showing ────────────────────────────────────────────────────────

/**
 * A camera picture at its final size (1,600 px long side, JPEG quality 0.85: 2.14) as bytes, read in
 * memory; the camera's own file in the cache is deleted at once.
 */
export async function preparePicture(uri: string, width: number, height: number): Promise<{ jpeg: Uint8Array; width: number; height: number }> {
  const long = Math.max(width, height);
  const scale = Math.min(1, PHOTOS.longSidePx / long);
  const size = width >= height ? { width: Math.round(width * scale), height: null } : { width: null, height: Math.round(height * scale) };
  try {
    const image = await ImageManipulator.manipulate(uri).resize(size).renderAsync();
    const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: PHOTOS.jpegQuality, base64: true });
    if (saved.base64 == null) throw new Error('Could not read the photo');
    await RNBlobUtil.fs.unlink(saved.uri.replace('file://', '')).catch(() => {});
    return { jpeg: bytes(saved.base64), width: saved.width, height: saved.height };
  } finally {
    await discardPicture(uri);
  }
}

/** Deletes the camera's own file: a plain picture, which nothing may leave on the phone. */
export const discardPicture = (uri: string): Promise<void> => RNBlobUtil.fs.unlink(uri.replace('file://', '')).catch(() => {});

const opened = new Map<string, string>();

/** A photo as a data URI to draw (opened in memory; never written plain), or why it can't show. */
export async function openPhotoUri(owner: string, photo: { id: string; keyId: string }): Promise<{ kind: 'ok'; uri: string } | Exclude<PhotoRead, { kind: 'ok' }>> {
  const hit = opened.get(photo.id);
  if (hit) return { kind: 'ok', uri: hit };
  const r = await readPhoto({ owner, photoId: photo.id, keyId: photo.keyId, key: await photoKey(owner), files: photoFiles(owner), download: () => download(owner, photo.id) });
  if (r.kind !== 'ok') return r;
  const uri = `data:image/jpeg;base64,${base64(r.jpeg)}`;
  opened.set(photo.id, uri);
  while (opened.size > OPENED_PHOTOS) opened.delete(opened.keys().next().value!);
  return { kind: 'ok', uri };
}

/** Hands one photo to the system share sheet (after the user confirmed): it never goes through Swole's server or a feed. */
export async function sharePhoto(owner: string, photo: { id: string; keyId: string }): Promise<boolean> {
  if (!(await Sharing.isAvailableAsync())) return false;
  const r = await readPhoto({ owner, photoId: photo.id, keyId: photo.keyId, key: await photoKey(owner), files: photoFiles(owner), download: () => download(owner, photo.id) });
  if (r.kind !== 'ok') return false;
  const path = `${RNBlobUtil.fs.dirs.CacheDir}/${SHARE_FILE}`;
  await RNBlobUtil.fs.writeFile(path, base64(r.jpeg), 'base64');
  await Sharing.shareAsync(`file://${path}`, { mimeType: 'image/jpeg', UTI: 'public.jpeg', dialogTitle: 'Share this photo' });
  return true;
}

/** The plain JPEG of a photo for the data export (X-7: the user's own copy), or null. */
export async function photoForExport(owner: string, photo: { id: string; keyId: string }): Promise<Uint8Array | null> {
  const r = await readPhoto({ owner, photoId: photo.id, keyId: photo.keyId, key: await photoKey(owner), files: photoFiles(owner), download: () => download(owner, photo.id) });
  return r.kind === 'ok' ? r.jpeg : null;
}

// ── the lock ──────────────────────────────────────────────────────────────────

const lockName = (owner: string) => `swole.photoLock.${owner}`;

/** Whether this phone asks for the fingerprint, face or screen lock before showing photos (O-6). */
export const photoLockOn = async (owner: string) => (await SecureStore.getItemAsync(lockName(owner))) === '1';

const lock = createPhotoLock({ isOn: photoLockOn, check: async () => (await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock progress photos' })).success });
AppState.addEventListener('change', (s) => {
  if (s === 'background') lock.forget();
});
// The next account on the phone passes its own lock.
onSignOut(() => lock.forget());

/** Turns the lock on (after a successful check, so the user can pass it) or off. Resolves whether it is on. */
export async function setPhotoLock(owner: string, on: boolean): Promise<boolean> {
  if (on) {
    if (!(await LocalAuthentication.hasHardwareAsync()) || !(await LocalAuthentication.isEnrolledAsync())) return false;
    const r = await LocalAuthentication.authenticateAsync({ promptMessage: 'Lock progress photos' });
    if (!r.success) return false;
    lock.passed(owner);
  }
  await SecureStore.setItemAsync(lockName(owner), on ? '1' : '0');
  return on;
}

/** Passes the lock: true when it is off, already passed by this user since the app came to the front, or passed now. */
export const unlockPhotos = (owner: string): Promise<boolean> => lock.unlock(owner);
