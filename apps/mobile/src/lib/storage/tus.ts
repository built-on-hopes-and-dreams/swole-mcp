/**
 * One file into a Supabase Storage bucket in pieces, picking an interrupted upload up where it stopped
 * (TUS: https://supabase.com/docs/guides/storage/uploads/resumable-uploads; POST creates the upload and
 * answers its Location; HEAD gives the offset reached; PATCH sends from it; chunks of 6 MB). RN-free:
 * the phone passes its HTTP and files, tests pass fakes.
 */

/** Supabase's resumable uploads take 6 MB chunks (all but the last exactly this size). */
export const TUS_CHUNK_BYTES = 6 * 1024 * 1024;

export interface HttpResponse {
  status: number;
  header(name: string): string | null;
  text(): Promise<string>;
}
export type Http = (method: 'POST' | 'HEAD' | 'PATCH' | 'DELETE', url: string, headers: Record<string, string>, body?: Uint8Array) => Promise<HttpResponse>;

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

export interface TusFile {
  bucket: string;
  path: string;
  contentType: string;
  size: number;
  read(offset: number, length: number): Promise<Uint8Array> | Uint8Array;
}

/**
 * Sends one file to the end. `url` is where an earlier try got to, `created` keeps it for the next one.
 * 'stopped' once `stop` says so between pieces; 'waiting' when the server or the network didn't take it.
 */
export async function tusUpload(
  d: { http: Http; storageUrl: string; headers: Record<string, string> },
  f: TusFile,
  o: { url: string | null; created: (url: string) => void; stop: () => boolean },
): Promise<{ result: 'done' | 'waiting' | 'stopped'; url: string | null }> {
  const tus = { ...d.headers, 'tus-resumable': '1.0.0' };
  let url = o.url;
  let offset = 0;
  if (url) {
    const head = await d.http('HEAD', url, tus);
    if (head.status === 200 || head.status === 204) offset = Number(head.header('upload-offset') ?? 0);
    else if (head.status === 404 || head.status === 410) url = null;
    else return { result: 'waiting', url };
  }
  if (!url) {
    const made = await d.http('POST', `${d.storageUrl}/upload/resumable`, {
      ...tus,
      'upload-length': String(f.size),
      'x-upsert': 'true',
      'upload-metadata': [`bucketName ${btoa(f.bucket)}`, `objectName ${btoa(f.path)}`, `contentType ${btoa(f.contentType)}`].join(','),
    });
    url = made.header('location');
    if (made.status !== 201 || !url) return { result: 'waiting', url: null };
    o.created(url);
  }
  while (offset < f.size) {
    if (o.stop()) return { result: 'stopped', url };
    const chunk = await f.read(offset, Math.min(TUS_CHUNK_BYTES, f.size - offset));
    const r = await d.http('PATCH', url, { ...tus, 'upload-offset': String(offset), 'content-type': 'application/offset+octet-stream' }, chunk);
    if (r.status !== 204) return { result: 'waiting', url };
    offset = Number(r.header('upload-offset') ?? offset + chunk.length);
  }
  return { result: o.stop() ? 'stopped' : 'done', url };
}

/** Ends an upload and removes the object it made, if any. True only once the bucket answered that both are gone; a failed request or any other answer is false. */
export async function removeUploaded(d: { http: Http; storageUrl: string; headers: Record<string, string> }, bucket: string, path: string, uploadUrl: string | null): Promise<boolean> {
  const gone = async (req: Promise<HttpResponse>) => {
    const r = await req.catch(() => null);
    return r !== null && (await storageGone(r));
  };
  const ended = uploadUrl ? await gone(d.http('DELETE', uploadUrl, { ...d.headers, 'tus-resumable': '1.0.0' })) : true;
  const removed = await gone(d.http('DELETE', `${d.storageUrl}/object/${bucket}/${path}`, d.headers));
  return ended && removed;
}
