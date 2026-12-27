/**
 * The phone's side of a workout's photos and videos (ADR 0088): taking or choosing one, its picture
 * drawn anew at its final size (so nothing the camera wrote into the file, where it was taken among it,
 * is left), a video kept as it was picked until it is made small (queue.ts, modules/video-prep), the
 * files in the app's own folder, and the queue run whenever no workout is running.
 */
import { AppState } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { createStore } from 'zustand/vanilla';
import { WORKOUT_MEDIA, WORKOUT_MEDIA_BUCKET, workoutMediaPath, type WorkoutMedia, type WorkoutMediaKind } from '@swole/shared';
import { VideoPrep } from '../../../modules/video-prep';
import { EngineStoppedError, type Engine } from '../../data/engine';
import { RETRY_WAITS_S, STORAGE_URL, storageHttp, storageToken } from '../../lib/storage/phone';
import { notices } from '../../ui/notice/notices';
import { createMediaQueue, cutOf, mediaFile, sizeWithin, tooLong, type MediaFiles, type MediaQueue } from './queue';

export interface MediaTarget {
  workoutId: string;
  /** Null: the whole workout. */
  exerciseInstanceId: string | null;
  /** Null: the whole exercise. */
  setId: string | null;
}

// ── files ─────────────────────────────────────────────────────────────────────

/** Kept until they are uploaded; then moved to the cache, which Android empties when the phone runs out of room. */
const kept = (owner: string) => new Directory(Paths.document, 'workout-media', owner);
const spare = (owner: string) => new Directory(Paths.cache, 'workout-media', owner);
const keptFile = (owner: string, name: string) => {
  const dir = kept(owner);
  if (!dir.exists) dir.create({ intermediates: true });
  return new File(dir, name);
};
const removeFile = (f: File) => {
  if (f.exists) f.delete();
};

const filesOf = (owner: string): MediaFiles => ({
  size: (name) => {
    const f = new File(kept(owner), name);
    return f.exists ? f.size : null;
  },
  async read(name, offset, length) {
    const h = new File(kept(owner), name).open();
    try {
      h.offset = offset;
      return await h.readBytes(length);
    } finally {
      h.close();
    }
  },
  remove(name) {
    removeFile(new File(kept(owner), name));
    removeFile(new File(spare(owner), name));
  },
  waiting: () => (kept(owner).exists ? kept(owner).list().map((f) => f.name) : []),
  release(name) {
    const dir = spare(owner);
    if (!dir.exists) dir.create({ intermediates: true });
    const f = new File(kept(owner), name);
    if (f.exists) f.moveSync(new File(dir, name), { overwrite: true });
  },
});

/** One of its files on this phone, or null. */
export function localMedia(owner: string, id: string, file: WorkoutMediaKind | 'thumb' | 'original'): string | null {
  for (const dir of [kept(owner), spare(owner)]) {
    const f = new File(dir, mediaFile(id, file));
    if (f.exists) return f.uri;
  }
  return null;
}

/** Where it is read from when this phone has no copy: the private bucket, with the reader's own session. */
export const remoteMedia = (owner: string, id: string, file: WorkoutMediaKind | 'thumb') => `${STORAGE_URL}/object/authenticated/${WORKOUT_MEDIA_BUCKET}/${workoutMediaPath(owner, id, file)}`;

// ── the queue ─────────────────────────────────────────────────────────────────

const queues = new WeakMap<Engine, MediaQueue>();
export function mediaQueue(engine: Engine): MediaQueue {
  let q = queues.get(engine);
  if (!q) {
    q = createMediaQueue({
      owner: engine.owner,
      storageUrl: STORAGE_URL,
      token: storageToken,
      http: storageHttp,
      files: filesOf(engine.owner),
      async shrink(from, to, cut) {
        // Written beside and moved over, so a file by the real name is always a whole one.
        const part = keptFile(engine.owner, `${to}.part`);
        removeFile(part);
        try {
          await VideoPrep!.shrink(keptFile(engine.owner, from).uri, part.uri, { ...cut, shortSide: WORKOUT_MEDIA.videoPx, bitrate: WORKOUT_MEDIA.videoBitrate });
        } catch (e) {
          if ((e as { code?: unknown }).code === 'ERR_STOPPED') return 'stopped';
          throw e;
        }
        part.moveSync(keptFile(engine.owner, to), { overwrite: true });
        return 'made';
      },
      drafts: engine.drafts,
      row: (id) => engine.aggregates('workout_media', { id })[0]?.value ?? null,
      refused: (id) => engine.rejected().some((r) => r.command === 'add_workout_media' && (r.input as { mediaId?: string }).mediaId === id),
      run: (name, input) => engine.run(name, input),
      answered: () => engine.status().pending === 0,
      busy: () => engine.read('workouts', { ended_at: null }, [], 1).length > 0,
      now: () => Date.now(),
    });
    queues.set(engine, q);
  }
  return q;
}

const kicks = new WeakMap<Engine, () => void>();
/** Goes on with what is left now (one just added after a workout, Try again). */
export const kickMedia = (engine: Engine) => kicks.get(engine)?.();

/** Runs the queue now, when a workout ends, on each return to the app and after failures (growing waits). Returns stop. */
export function startMediaQueue(engine: Engine): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let failures = 0;
  let stopped = false;
  const go = () => {
    if (stopped) return;
    if (timer) clearTimeout(timer);
    timer = null;
    void mediaQueue(engine)
      .run()
      .then(
        (r) => {
          if (stopped) return;
          failures = r === 'waiting' ? failures + 1 : 0;
          if (r === 'waiting') timer = setTimeout(go, RETRY_WAITS_S[Math.min(failures, RETRY_WAITS_S.length) - 1]! * 1000);
        },
        (e: unknown) => {
          // The user's data closed under the run (sign-out, ADR 0058): what is left waits for their next sign-in.
          if (!(e instanceof EngineStoppedError)) throw e;
        },
      );
  };
  kicks.set(engine, go);
  mediaQueue(engine).sweep();
  go();
  const sub = AppState.addEventListener('change', (s) => s === 'active' && go());
  const running = () => engine.read('workouts', { ended_at: null }, [], 1).length > 0;
  let was = running();
  const unWorkouts = engine.subscribe(['workouts'], () => {
    const is = running();
    if (was && !is) go();
    // Its encoder would take the phone's speed from the workout; it starts over afterwards.
    if (!was && is) void VideoPrep?.stop();
    was = is;
  });
  // One refused, tried again or let go.
  const unRefused = engine.subscribe(['_rejected'], go);
  return () => {
    stopped = true;
    unRefused();
    kicks.delete(engine);
    unWorkouts();
    sub.remove();
    if (timer) clearTimeout(timer);
    void VideoPrep?.stop();
  };
}

// ── taking, choosing, adding ──────────────────────────────────────────────────

export type MediaSource = 'photo' | 'video' | 'library';
/** Videos can be made ready on Android only so far. */
export const canFilm = VideoPrep !== null;

/** Which part the camera or gallery was opened for: Android may end the app meanwhile, and hands the pick to the next start. */
const PICK_DRAFT = { kind: 'workout-media', id: 'picking' } as const;

/** Those being added now, by where they go: their strip shows a place for each. */
export const adding = createStore<{ to: readonly MediaTarget[] }>(() => ({ to: [] }));

const say = (title: string, body: string) => notices.show({ key: 'workout-media', group: 'workout-media', title, body });
export const mediaOf = (engine: Engine, workoutId: string) => engine.aggregates('workout_media', { workout_id: workoutId }, [['created_at', 'asc'], ['id', 'asc']]).map((x) => x.value);

/** Asks which minute of a longer video to keep: its start, ms; null drops it. */
export type Trim = (video: { uri: string; durationMs: number }) => Promise<number | null>;

/** Takes or chooses photos and videos and adds them to a part of a workout. */
export async function addMedia(engine: Engine, target: MediaTarget, source: MediaSource, trim: Trim): Promise<void> {
  const left = WORKOUT_MEDIA.perWorkout - mediaOf(engine, target.workoutId).length;
  if (left <= 0) return say('This workout is full', `It holds up to ${WORKOUT_MEDIA.perWorkout} photos and videos.`);
  if (source !== 'library' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return say('No camera', 'Allow the camera for Swole in your phone’s settings, or choose from your gallery.');
  engine.drafts.put(PICK_DRAFT.kind, PICK_DRAFT.id, target);
  let picked: ImagePicker.ImagePickerResult;
  try {
    picked =
      source === 'library'
        ? await ImagePicker.launchImageLibraryAsync({ mediaTypes: canFilm ? ['images', 'videos'] : ['images'], allowsMultipleSelection: left > 1, selectionLimit: left, orderedSelection: true, quality: 1, exif: false })
        : await ImagePicker.launchCameraAsync({ mediaTypes: source === 'photo' ? ['images'] : ['videos'], quality: 1, exif: false, videoMaxDuration: WORKOUT_MEDIA.videoSec });
  } catch (e) {
    return say(source === 'library' ? 'Couldn’t open your gallery' : 'Couldn’t open the camera', e instanceof Error ? e.message : String(e));
  } finally {
    engine.drafts.remove(PICK_DRAFT.kind, PICK_DRAFT.id);
  }
  if (!picked.canceled) await addPicked(engine, target, picked.assets.slice(0, left), trim);
}

/** Adds what was picked when Android ended the app under the camera or the gallery. */
export async function addPickedWhileClosed(engine: Engine, trim: Trim): Promise<void> {
  const target = engine.drafts.get<MediaTarget>(PICK_DRAFT.kind, PICK_DRAFT.id);
  if (!target) return;
  engine.drafts.remove(PICK_DRAFT.kind, PICK_DRAFT.id);
  const r = await ImagePicker.getPendingResultAsync();
  if (r && 'assets' in r && r.assets) await addPicked(engine, target, r.assets, trim);
}

async function addPicked(engine: Engine, target: MediaTarget, assets: readonly ImagePicker.ImagePickerAsset[], trim: Trim) {
  for (const a of assets) {
    adding.setState((s) => ({ to: [...s.to, target] }));
    try {
      await (a.type === 'video' ? addVideo(engine, target, a.uri, trim) : addPhoto(engine, target, a.uri));
    } catch (e) {
      say(a.type === 'video' ? 'That video wasn’t added' : 'That photo wasn’t added', e instanceof Error ? e.message : String(e));
    } finally {
      adding.setState((s) => ({ to: s.to.toSpliced(s.to.indexOf(target), 1) }));
    }
  }
  kickMedia(engine);
}

async function addPhoto(engine: Engine, target: MediaTarget, uri: string) {
  const id = engine.uuid();
  const { owner } = engine;
  try {
    const seen = await ImageManipulator.manipulate(uri).renderAsync();
    const size = sizeWithin(seen.width, seen.height, { long: WORKOUT_MEDIA.photoPx });
    const small = sizeWithin(seen.width, seen.height, { long: WORKOUT_MEDIA.thumbPx });
    const full = await (await ImageManipulator.manipulate(seen).resize(size).renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: WORKOUT_MEDIA.photoQuality });
    const thumb = await (await ImageManipulator.manipulate(seen).resize(small).renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: WORKOUT_MEDIA.thumbQuality });
    await new File(full.uri).move(keptFile(owner, mediaFile(id, 'photo')));
    await new File(thumb.uri).move(keptFile(owner, mediaFile(id, 'thumb')));
    await record(engine, target, { id, kind: 'photo', width: full.width, height: full.height, durationMs: null }, null);
  } catch (e) {
    await mediaQueue(engine).drop(id, 'photo');
    throw e;
  } finally {
    dropPick(uri);
  }
}

async function addVideo(engine: Engine, target: MediaTarget, uri: string, trim: Trim) {
  const id = engine.uuid();
  const { owner } = engine;
  try {
    const seen = await VideoPrep!.info(uri);
    const start = tooLong(seen.durationMs) ? await trim({ uri, durationMs: seen.durationMs }) : 0;
    if (start === null) return;
    const cut = cutOf(seen.durationMs, start);
    await VideoPrep!.frame(uri, cut.startMs, WORKOUT_MEDIA.thumbPx, WORKOUT_MEDIA.thumbQuality, keptFile(owner, mediaFile(id, 'thumb')).uri);
    await new File(uri).copy(keptFile(owner, mediaFile(id, 'original')));
    await record(engine, target, { id, kind: 'video', ...sizeWithin(seen.width, seen.height, { short: WORKOUT_MEDIA.videoPx }), durationMs: cut.endMs - cut.startMs }, cut);
  } catch (e) {
    await mediaQueue(engine).drop(id, 'video');
    throw e;
  } finally {
    dropPick(uri);
  }
}

async function record(engine: Engine, target: MediaTarget, m: Pick<WorkoutMedia, 'id' | 'kind' | 'width' | 'height' | 'durationMs'>, cut: { startMs: number; endMs: number } | null) {
  // The job first: a row without one would wait for ever.
  mediaQueue(engine).add(m.id, { kind: m.kind, cut });
  const { id, ...rest } = m;
  // The set may have gone while the camera was open: it goes where that set's others went.
  const w = engine.aggregates('workout', { id: target.workoutId })[0]?.value;
  const exercise = w?.exercises.find((e) => e.id === target.exerciseInstanceId);
  const set = exercise?.sets.find((s) => s.id === target.setId);
  await engine.run('add_workout_media', { mediaId: id, workoutId: target.workoutId, exerciseInstanceId: exercise?.id ?? null, setId: set?.id ?? null, ...rest });
  mediaQueue(engine).added(m.id);
}

/** The picker's own copy in the cache: never the user's original. */
function dropPick(uri: string) {
  if (uri.startsWith(Paths.cache.uri)) removeFile(new File(uri));
}

/** Deletes one everywhere: its row, its files here and in the bucket. */
export async function deleteMedia(engine: Engine, m: Pick<WorkoutMedia, 'id' | 'kind'>): Promise<void> {
  await engine.run('delete_workout_media', { mediaId: m.id });
  await mediaQueue(engine).drop(m.id, m.kind);
}

/** One's whole file, for the user's own copy of their data; null when it can't be had. */
export async function mediaBytes(owner: string, m: Pick<WorkoutMedia, 'id' | 'kind'>): Promise<Uint8Array | null> {
  const here = localMedia(owner, m.id, m.kind);
  if (here) return new File(here).bytes();
  const token = await storageToken();
  if (!token) return null;
  const r = await fetch(remoteMedia(owner, m.id, m.kind), { headers: { authorization: `Bearer ${token}` } });
  return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
}
