/**
 * The progress-photo upload queue (lifestyle 2.4): separate from the command outbox, so a large upload
 * never holds up other syncs. It uploads sealed photos (crypto.ts; the queue never sees a plain byte)
 * to the private `body-photos` bucket with Supabase Storage's resumable TUS uploads, picks an
 * interrupted upload up where it stopped, and records the photo (`record_body_photo`, a command like
 * every write) only after its upload succeeded. Deleting a photo before its upload finishes cancels
 * the upload and removes whatever reached the bucket. RN-free: the phone passes its files, HTTP and
 * session (service.ts); tests pass fakes.
 *
 * TUS: https://supabase.com/docs/guides/storage/uploads/resumable-uploads (POST creates the upload
 * and answers its Location; HEAD gives the offset reached; PATCH sends from it; chunks of 6 MB).
 */
import { CommandError, bodyPhotoPath, type CommandInput, type CommandName } from '@swole/shared';

export const PHOTO_BUCKET = 'body-photos';
/** Supabase's resumable uploads take 6 MB chunks (all but the last exactly this size). */
export const TUS_CHUNK_BYTES = 6 * 1024 * 1024;
/** The queue lives in one phone-only draft (engine.drafts): kind and id. */
export const QUEUE_DRAFT = { kind: 'photo-upload', id: 'queue' } as const;

/** Refusals of `record_body_photo` a retry can't change (no consent, a key the account doesn't name, a time in the future). */
export const FINAL_REFUSALS: readonly string[] = ['forbidden', 'invalid'];

export interface UploadItem {
  photoId: string;
  at: string;
  pose: 'front' | 'side' | 'back';
  width: number;
  height: number;
  keyId: string;
  /** The TUS upload's URL once created (resumes from here after an interruption). */
  uploadUrl: string | null;
  attempts: number;
}

/** Sealed photo files in the app's private storage (never the gallery). */
export interface PhotoFiles {
  read(photoId: string): Promise<Uint8Array | null>;
  write(photoId: string, sealed: Uint8Array): Promise<void>;
  remove(photoId: string): Promise<void>;
  /** The ids of every sealed file kept. */
  list(): Promise<string[]>;
}

export interface HttpResponse {
  status: number;
  header(name: string): string | null;
  text(): Promise<string>;
}

/**
 * Supabase Storage's error code for a key that isn't there. Storage renders every 4xx error as HTTP 400
 * with the real status in the body (storage-api error-handler: `{"statusCode":"404","code":"NoSuchKey",
 * "error":"not_found"}` for DELETE /object of a missing object); storage-js's `exists()` reads it the same way.
 */
export const STORAGE_NO_SUCH_KEY = 'NoSuchKey';

/**
 * The one "gone" rule for removing from the bucket: a 2xx answer, HTTP 404 (a TUS upload that isn't
 * there), or Storage's NoSuchKey error whatever its status. Anything else, a refusal included, is not gone.
 */
export async function storageGone(r: HttpResponse): Promise<boolean> {
  if ((r.status >= 200 && r.status < 300) || r.status === 404) return true;
  const body = await r.text().catch(() => '');
  try {
    return (JSON.parse(body) as { code?: unknown } | null)?.code === STORAGE_NO_SUCH_KEY;
  } catch {
    return false;
  }
}
export type Http = (method: 'POST' | 'HEAD' | 'PATCH' | 'DELETE', url: string, headers: Record<string, string>, body?: Uint8Array) => Promise<HttpResponse>;

export interface QueueDeps {
  owner: string;
  /** `${supabaseUrl}/storage/v1`. */
  storageUrl: string;
  /** The signed-in user's access token, or null when signed out (the queue waits). */
  token: () => Promise<string | null>;
  http: Http;
  files: PhotoFiles;
  drafts: { get<T>(kind: string, id: string): T | null; put(kind: string, id: string, value: unknown): void };
  run: <N extends CommandName>(name: N, input: CommandInput<N>) => Promise<unknown>;
  /** Photos whose delete is held for Undo: not uploaded meanwhile (the delete may remove them; Undo kicks the queue). */
  held: () => readonly string[];
  /** A photo the record command refused for good (no consent, a key the account doesn't name): it is gone everywhere, and said so. */
  refused: (item: UploadItem, reason: string) => void;
}

export interface PhotoQueue {
  /** Items not uploaded yet, oldest first. */
  pending(): UploadItem[];
  add(item: Omit<UploadItem, 'uploadUrl' | 'attempts'>): void;
  /** Cancels an upload (a photo deleted before it finished): stops it, removes what reached the bucket, forgets it. */
  cancel(photoId: string): Promise<void>;
  /**
   * Removes a photo whose record the server refused after this phone had run it (it passed here, so
   * it already left the queue): its object leaves the bucket and its sealed copy the phone. False
   * when signed out or the bucket's delete didn't succeed (the copy is kept; try later).
   */
  forget(photoId: string): Promise<boolean>;
  /** Uploads what is waiting, one at a time, past photos whose delete is held. Resolves when nothing else waits or a step failed (retry later). */
  run(): Promise<'done' | 'waiting'>;
}

const b64 = (s: string) => btoa(s);

export function createPhotoQueue(d: QueueDeps): PhotoQueue {
  const list = (): UploadItem[] => d.drafts.get<UploadItem[]>(QUEUE_DRAFT.kind, QUEUE_DRAFT.id) ?? [];
  const save = (items: UploadItem[]) => d.drafts.put(QUEUE_DRAFT.kind, QUEUE_DRAFT.id, items);
  const update = (photoId: string, patch: Partial<UploadItem>) => save(list().map((i) => (i.photoId === photoId ? { ...i, ...patch } : i)));
  const cancelled = new Set<string>();
  let running: Promise<'done' | 'waiting'> | null = null;
  const path = (id: string) => bodyPhotoPath(d.owner, id);
  const auth = async () => {
    const token = await d.token();
    return token ? { authorization: `Bearer ${token}` } : null;
  };

  /** One item to the end: create (or find) the upload, send from its offset, record the photo. */
  async function upload(item: UploadItem): Promise<boolean> {
    const headers = await auth();
    if (!headers) return false;
    const sealed = await d.files.read(item.photoId);
    if (!sealed) {
      // The file is gone (the app's data was cleared): nothing to upload.
      save(list().filter((i) => i.photoId !== item.photoId));
      return true;
    }
    const tus = { ...headers, 'tus-resumable': '1.0.0' };
    let url = item.uploadUrl;
    let offset = 0;
    if (url) {
      const head = await d.http('HEAD', url, tus);
      if (head.status === 200 || head.status === 204) offset = Number(head.header('upload-offset') ?? 0);
      else if (head.status === 404 || head.status === 410) url = null;
      else return false;
    }
    if (!url) {
      const created = await d.http('POST', `${d.storageUrl}/upload/resumable`, {
        ...tus,
        'upload-length': String(sealed.length),
        'x-upsert': 'true',
        'upload-metadata': [`bucketName ${b64(PHOTO_BUCKET)}`, `objectName ${b64(path(item.photoId))}`, `contentType ${b64('application/octet-stream')}`].join(','),
      });
      url = created.header('location');
      if (created.status !== 201 || !url) return false;
      update(item.photoId, { uploadUrl: url });
    }
    while (offset < sealed.length) {
      if (cancelled.has(item.photoId)) return true;
      const chunk = sealed.subarray(offset, Math.min(sealed.length, offset + TUS_CHUNK_BYTES));
      const r = await d.http('PATCH', url, { ...tus, 'upload-offset': String(offset), 'content-type': 'application/offset+octet-stream' }, chunk);
      if (r.status !== 204) return false;
      offset = Number(r.header('upload-offset') ?? offset + chunk.length);
    }
    if (cancelled.has(item.photoId)) return true;
    try {
      await d.run('record_body_photo', { photoId: item.photoId, at: item.at, pose: item.pose, width: item.width, height: item.height, keyId: item.keyId });
    } catch (e) {
      // Refused for a reason a retry doesn't change: the object leaves the bucket and the photo this
      // phone, and the user is told. Anything else (offline, a server error) waits for the next run.
      if (!(e instanceof CommandError) || !FINAL_REFUSALS.includes(e.code)) throw e;
      save(list().filter((i) => i.photoId !== item.photoId));
      await removeUploaded(item.photoId, url, headers);
      await d.files.remove(item.photoId);
      d.refused(item, e.message);
      return true;
    }
    save(list().filter((i) => i.photoId !== item.photoId));
    return true;
  }

  /**
   * Ends a TUS upload and removes the object it made, if any. True only once the bucket answered that
   * both are gone (storageGone); a failed request or any other answer is false.
   */
  async function removeUploaded(photoId: string, uploadUrl: string | null, headers: Record<string, string>): Promise<boolean> {
    const gone = async (req: Promise<HttpResponse>) => {
      const r = await req.catch(() => null);
      return r !== null && (await storageGone(r));
    };
    const ended = uploadUrl ? await gone(d.http('DELETE', uploadUrl, { ...headers, 'tus-resumable': '1.0.0' })) : true;
    const removed = await gone(d.http('DELETE', `${d.storageUrl}/object/${PHOTO_BUCKET}/${path(photoId)}`, headers));
    return ended && removed;
  }

  async function drain(): Promise<'done' | 'waiting'> {
    for (;;) {
      const held = new Set(d.held());
      const next = list().find((i) => !cancelled.has(i.photoId) && !held.has(i.photoId));
      if (!next) return 'done';
      let ok = false;
      try {
        ok = await upload(next);
      } catch {
        ok = false;
      }
      if (!ok) {
        update(next.photoId, { attempts: next.attempts + 1 });
        return 'waiting';
      }
    }
  }

  return {
    pending: list,
    add(item) {
      save([...list().filter((i) => i.photoId !== item.photoId), { ...item, uploadUrl: null, attempts: 0 }]);
    },
    async cancel(photoId) {
      const item = list().find((i) => i.photoId === photoId);
      cancelled.add(photoId);
      save(list().filter((i) => i.photoId !== photoId));
      await running?.catch(() => 'waiting');
      const headers = await auth();
      // A finished upload left an object behind: remove it too.
      if (headers) await removeUploaded(photoId, item?.uploadUrl ?? null, headers);
      await d.files.remove(photoId);
    },
    async forget(photoId) {
      const headers = await auth();
      if (!headers || !(await removeUploaded(photoId, null, headers))) return false;
      await d.files.remove(photoId);
      return true;
    },
    run() {
      running ??= drain().finally(() => {
        running = null;
      });
      return running;
    },
  };
}

// ── refusals that come back through sync ──────────────────────────────────────

/** A refused command as the engine lists it under "Couldn't sync". */
export interface Refusal {
  changeId: string;
  command: string;
  input: unknown;
  error: { error: string; message: string };
}

/** The photos whose `record_body_photo` the server refused and the phone still lists: their sealed copies are kept (the sweep must not take them). */
export const refusedPhotoIds = (rejected: readonly Refusal[]): string[] =>
  rejected.filter((r) => r.command === 'record_body_photo').map((r) => (r.input as { photoId: string }).photoId);

/** Photos refused for a reason a retry might change, last seen listed (phone-only draft): one that leaves the list unrecorded was discarded. */
export const WATCHED_DRAFT = { kind: 'photo-refused', id: 'watched' } as const;

export interface RefusalDeps {
  rejected(): readonly Refusal[];
  discard(changeId: string): void;
  /** Whether the photo's row is there now (a Try again recorded it). */
  recorded(photoId: string): boolean;
  drafts: { get<T>(kind: string, id: string): T | null; put(kind: string, id: string, value: unknown): void };
  refused: (item: Pick<UploadItem, 'photoId' | 'at' | 'pose'>, reason: string) => void;
}

/**
 * Settles `record_body_photo` commands the server refused after the phone ran them (the photo passed
 * here, so the queue had let it go, and the refusal arrives with a sync): no sealed copy is lost
 * while it can still be recorded, and nothing is left in the bucket once it can't.
 * - A final refusal (FINAL_REFUSALS) is the queue's own refusal, arrived later: the object leaves the
 *   bucket and the copy the phone, the user is told, and it leaves "Couldn't sync".
 * - Any other stays under "Couldn't sync" with its sealed copy kept (refusedPhotoIds), so Try again
 *   records it; once it leaves the list unrecorded (Discard), the object and copy go.
 */
export async function settleRefusedRecords(d: RefusalDeps, queue: Pick<PhotoQueue, 'forget'>): Promise<void> {
  const records = d.rejected().filter((r) => r.command === 'record_body_photo');
  const watching = new Set<string>();
  for (const r of records) {
    const input = r.input as Pick<UploadItem, 'photoId' | 'at' | 'pose'>;
    if (!FINAL_REFUSALS.includes(r.error.error)) {
      watching.add(input.photoId);
      continue;
    }
    if (!(await queue.forget(input.photoId))) {
      continue;
    }
    d.discard(r.changeId);
    d.refused(input, r.error.message);
  }
  for (const id of d.drafts.get<string[]>(WATCHED_DRAFT.kind, WATCHED_DRAFT.id) ?? [])
    if (!watching.has(id) && !d.recorded(id) && !(await queue.forget(id))) watching.add(id);
  d.drafts.put(WATCHED_DRAFT.kind, WATCHED_DRAFT.id, [...watching]);
}
