/**
 * The uploads of a workout's photos and videos (ADR 0088). The row is written when one is added; this
 * makes a video small and sends the files afterwards, then says they arrived (`finish_workout_media_upload`).
 * It is separate from the command outbox, so a large file never holds up a sync; it does nothing while a
 * workout runs, so logging never waits for it; and it picks up where it stopped however the app ended.
 * RN-free: the phone passes its files, encoder, HTTP and session (service.ts); tests pass fakes.
 */
import { WORKOUT_MEDIA, WORKOUT_MEDIA_BUCKET, workoutMediaPath, type CommandInput, type CommandName, type WorkoutMedia, type WorkoutMediaKind } from '@swole/shared';
import { removeUploaded, tusUpload, type Http } from '../../lib/storage/tus';

/** What is left to do, by media id, in one phone-only draft (engine.drafts): kind and id. */
export const MEDIA_JOBS = { kind: 'workout-media', id: 'jobs' } as const;

export interface MediaJob {
  kind: WorkoutMediaKind;
  /** The stretch of the picked video to keep; the original waits beside it until that is made. Null for a photo, and once made. */
  cut: { startMs: number; endMs: number } | null;
  /** Where each file's upload got to. */
  urls: { full?: string; thumb?: string };
  sent: ('full' | 'thumb')[];
  /** The phone could not make it (a video it can't read): it waits for Try again or a delete. */
  failed: boolean;
  /** Its row was written. One without never was: the app closed while it was being added. */
  added: boolean;
  /** Its row went (with its workout, say) at this time; what is here is kept as long as the bucket keeps its files. */
  goneAt: number | null;
  /** The server refused its row, which waits under "Couldn't sync". */
  refused: boolean;
  /** The user discarded its workout, which nothing brings back: its files go once the server has taken that. */
  letGo: boolean;
}
export type MediaJobs = Record<string, MediaJob>;

/** What went with a workout can come back this long: an agent's change is kept 2 years (sync.keep_change_set), and the bucket keeps its files by the same rule. */
export const GONE_KEEP_MS = 731 * 86_400_000;

export const mediaFile = (id: string, file: WorkoutMediaKind | 'thumb' | 'original') => (file === 'original' ? `${id}.original` : workoutMediaPath('', id, file).slice(1));

/** The files of this user's photos and videos on this phone, by name (mediaFile). */
export interface MediaFiles {
  size(name: string): number | null;
  read(name: string, offset: number, length: number): Promise<Uint8Array>;
  remove(name: string): void;
  /** Every one that waits here, half-written ones too. */
  waiting(): string[];
  /** Uploaded: from now on Android may clear it when the phone runs out of room. */
  release(name: string): void;
}

/** The user discards the workout these are of (or, `on` false, could not). */
export function letGo(drafts: MediaQueueDeps['drafts'], ids: readonly string[], on = true) {
  const all = drafts.get<MediaJobs>(MEDIA_JOBS.kind, MEDIA_JOBS.id) ?? {};
  const mine = ids.filter((id) => all[id]);
  if (mine.length) drafts.put(MEDIA_JOBS.kind, MEDIA_JOBS.id, { ...all, ...Object.fromEntries(mine.map((id) => [id, { ...all[id]!, letGo: on }])) });
}

export interface MediaQueueDeps {
  owner: string;
  /** `${supabaseUrl}/storage/v1`. */
  storageUrl: string;
  token: () => Promise<string | null>;
  http: Http;
  files: MediaFiles;
  /** Makes `to` from `from`: 'stopped' when it was told to stop or another is still being made; rejects when the phone can't read or write the video. Only a whole `to` is ever there. */
  shrink: (from: string, to: string, cut: { startMs: number; endMs: number }) => Promise<'made' | 'stopped'>;
  drafts: { get<T>(kind: string, id: string): T | null; put(kind: string, id: string, value: unknown): void };
  row: (id: string) => WorkoutMedia | null;
  /** Its add was refused by the server and still waits under "Couldn't sync". */
  refused: (id: string) => boolean;
  run: <N extends CommandName>(name: N, input: CommandInput<N>) => Promise<unknown>;
  /** Every change made on this phone has had the server's answer. */
  answered: () => boolean;
  /** A workout is running. */
  busy: () => boolean;
  now: () => number;
}

export interface MediaQueue {
  jobs(): MediaJobs;
  /** Before its row, which would wait for ever without it; `added` says the row is there. */
  add(id: string, job: Pick<MediaJob, 'kind' | 'cut'>): void;
  added(id: string): void;
  retry(id: string): void;
  /** Deletes one's files here and in the bucket, and whatever was left to do for it. */
  drop(id: string, kind: WorkoutMediaKind): Promise<void>;
  /** At the start, before any is added: files and jobs that never became a photo or video go. */
  sweep(): void;
  /** Does what is left, one at a time, and what is added meanwhile. 'waiting' when something should be tried again later, 'held' when a workout started. */
  run(): Promise<'done' | 'waiting' | 'held'>;
}

export function createMediaQueue(d: MediaQueueDeps): MediaQueue {
  const jobs = (): MediaJobs => d.drafts.get<MediaJobs>(MEDIA_JOBS.kind, MEDIA_JOBS.id) ?? {};
  const save = (id: string, next: Partial<MediaJob> | null) => {
    const all = { ...jobs() };
    if (next === null) delete all[id];
    else if (all[id]) all[id] = { ...all[id]!, ...next };
    else return;
    d.drafts.put(MEDIA_JOBS.kind, MEDIA_JOBS.id, all);
  };
  const local = (id: string, kind: WorkoutMediaKind) => [mediaFile(id, 'original'), mediaFile(id, kind), mediaFile(id, 'thumb')];
  const auth = async () => {
    const token = await d.token();
    return token ? { http: d.http, storageUrl: d.storageUrl, headers: { authorization: `Bearer ${token}` } } : null;
  };
  let running: Promise<'done' | 'waiting' | 'held'> | null = null;
  /** Asked again while it ran: it goes over what is left once more. */
  let again = false;

  async function one(id: string, job: MediaJob): Promise<'done' | 'waiting' | 'held'> {
    const full = mediaFile(id, job.kind);
    if (job.cut) {
      const original = mediaFile(id, 'original');
      try {
        if ((await d.shrink(original, full, job.cut)) === 'stopped') return d.busy() ? 'held' : 'waiting';
      } catch {
        save(id, { failed: true });
        return 'done';
      }
      // Deleted meanwhile.
      if (!jobs()[id]) {
        d.files.remove(full);
        return 'done';
      }
      save(id, { cut: null });
      d.files.remove(original);
    }
    for (const which of ['thumb', 'full'] as const) {
      const left = jobs()[id];
      if (!left) return 'done';
      if (left.sent.includes(which)) continue;
      const name = which === 'thumb' ? mediaFile(id, 'thumb') : full;
      const size = d.files.size(name);
      if (size === null) {
        save(id, { failed: true });
        return 'done';
      }
      const to = await auth();
      if (!to) return 'waiting';
      const { result } = await tusUpload(
        to,
        { bucket: WORKOUT_MEDIA_BUCKET, path: workoutMediaPath(d.owner, id, which === 'thumb' ? 'thumb' : job.kind), contentType: which === 'full' && job.kind === 'video' ? 'video/mp4' : 'image/jpeg', size, read: (at, n) => d.files.read(name, at, n) },
        { url: left.urls[which] ?? null, created: (url) => save(id, { urls: { ...jobs()[id]?.urls, [which]: url } }), stop: () => !jobs()[id] || d.busy() },
      );
      if (result === 'waiting') return 'waiting';
      if (result === 'stopped') return jobs()[id] ? 'held' : 'done';
      save(id, { sent: [...(jobs()[id]?.sent ?? []), which] });
    }
    if (!d.row(id)) return 'done';
    await d.run('finish_workout_media_upload', { mediaId: id });
    save(id, null);
    d.files.release(full);
    d.files.release(mediaFile(id, 'thumb'));
    return 'done';
  }

  async function drain(): Promise<'done' | 'waiting' | 'held'> {
    let result: 'done' | 'waiting' = 'done';
    // First, also while a workout runs: one whose row is there is neither gone nor refused, whatever was noted before.
    for (const [id, job] of Object.entries(jobs())) if ((job.goneAt !== null || job.refused || job.letGo) && d.row(id)) save(id, { goneAt: null, refused: false, letGo: false });
    for (const id of Object.keys(jobs())) {
      if (d.busy()) return 'held';
      const job = jobs()[id];
      if (!job) continue;
      if (!d.row(id)) {
        if (!job.added) continue;
        if (d.refused(id)) {
          save(id, { refused: true });
          continue;
        }
        // The refused change was let go.
        if (job.refused) await drop(id, job.kind);
        // Until then the server may still refuse the discard, and its row comes back.
        else if (job.letGo && d.answered()) await drop(id, job.kind);
        else if (job.letGo) result = 'waiting';
        else if (job.goneAt === null) save(id, { goneAt: d.now() });
        else if (d.now() - job.goneAt > GONE_KEEP_MS) await drop(id, job.kind);
        continue;
      }
      if (job.failed) continue;
      try {
        const r = await one(id, job);
        if (r === 'held') return 'held';
        if (r === 'waiting') result = 'waiting';
      } catch {
        // No connection, or a server error.
        result = 'waiting';
      }
    }
    return result;
  }

  async function drop(id: string, kind: WorkoutMediaKind): Promise<void> {
    const job = jobs()[id];
    save(id, null);
    for (const name of local(id, kind)) d.files.remove(name);
    // Uploaded files go with the row, on the server; what a stopped upload left goes from here.
    if (!job || (!job.urls.full && !job.urls.thumb)) return;
    const to = await auth();
    if (!to) return;
    for (const which of ['full', 'thumb'] as const)
      if (job.urls[which]) await removeUploaded(to, WORKOUT_MEDIA_BUCKET, workoutMediaPath(d.owner, id, which === 'thumb' ? 'thumb' : kind), job.urls[which]!);
  }

  return {
    jobs,
    add(id, job) {
      d.drafts.put(MEDIA_JOBS.kind, MEDIA_JOBS.id, { ...jobs(), [id]: { ...job, urls: {}, sent: [], failed: false, added: false, goneAt: null, refused: false, letGo: false } satisfies MediaJob });
    },
    added: (id) => save(id, { added: true }),
    sweep() {
      for (const [id, job] of Object.entries(jobs())) {
        if (job.added || d.refused(id)) continue;
        // Its row may have been written just before the app closed.
        if (d.row(id)) save(id, { added: true });
        else {
          save(id, null);
          for (const name of local(id, job.kind)) d.files.remove(name);
        }
      }
      const mine = new Set(Object.entries(jobs()).flatMap(([id, job]) => local(id, job.kind)));
      for (const name of d.files.waiting()) if (!mine.has(name)) d.files.remove(name);
    },
    retry: (id) => save(id, { failed: false }),
    drop,
    run() {
      if (running) again = true;
      running ??= (async () => {
        let result: 'done' | 'waiting' | 'held';
        do {
          again = false;
          result = await drain();
        } while (again && result !== 'held');
        return result;
      })().finally(() => {
        running = null;
      });
      return running;
    },
  };
}

/** Too long to keep whole: which minute of it is asked. */
export const tooLong = (durationMs: number) => durationMs > WORKOUT_MEDIA.videoSec * 1000 + WORKOUT_MEDIA.videoSlackMs;

/** The stretch a video keeps: all of it, or a minute from `startMs`. */
export function cutOf(durationMs: number, startMs = 0): { startMs: number; endMs: number } {
  const max = tooLong(durationMs) ? WORKOUT_MEDIA.videoSec * 1000 : durationMs;
  const start = Math.max(0, Math.min(startMs, durationMs - Math.min(max, durationMs)));
  return { startMs: Math.round(start), endMs: Math.round(Math.min(durationMs, start + max)) };
}

/** How large a picture is once its short or long side is brought down to a limit; never larger than it was, and even (video needs it). */
export function sizeWithin(w: number, h: number, limit: { short?: number; long?: number }): { width: number; height: number } {
  const scale = Math.min(1, limit.short ? limit.short / Math.min(w, h) : 1, limit.long ? limit.long / Math.max(w, h) : 1);
  const even = (n: number) => Math.max(2, Math.round((n * scale) / 2) * 2);
  return { width: even(w), height: even(h) };
}
