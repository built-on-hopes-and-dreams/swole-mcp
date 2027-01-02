/**
 * SwoleGPT's side of the import (docs/features/swolegpt-import.md): the person signs in to it in their
 * browser and allows one thing, a copy of what they saved. This server gets the code, changes it for a
 * token, reads the export once and keeps neither.
 */
import { createHash, randomBytes } from 'node:crypto';
import { SWOLEGPT_RETURN_PATH } from '@swole/shared';
import { z } from 'zod';

const SCOPE = 'swole:export';
/** The most an export may be: over five years of everything, logged daily (three are 6.5 MB). Working one out takes about 12 times its size, on a server of 512 MB. */
const MOST_BYTES = 12 * 1024 * 1024;
const PATIENCE_MS = 60_000;

/** SwoleGPT couldn't be read, in words for the person. */
export class SourceError extends Error {}

export interface Source {
  /** This server as SwoleGPT knows it: the document its client id is the address of. */
  readonly client: Readonly<Record<string, unknown>>;
  /** A sign-in to send the person to, and what to keep until they are back. */
  begin(): { url: string; state: string; verifier: string };
  /** The account's export, as text. */
  read(code: string, verifier: string): Promise<string>;
}

const tokenSchema = z.object({ access_token: z.string().min(1) });

export function swoleGptSource(o: { address: string; publicUrl: string; fetch: typeof fetch }): Source {
  const at = (path: string) => `${o.address}${path}`;
  const resource = at('/mcp');
  const clientId = `${o.publicUrl}/swolegpt/client.json`;
  const returnTo = `${o.publicUrl}/${SWOLEGPT_RETURN_PATH}`;

  /** One call, or why there was no answer. */
  const call = async (what: string, url: string, init: RequestInit): Promise<Response> => {
    try {
      return await o.fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(PATIENCE_MS) });
    } catch (e) {
      throw new SourceError(`SwoleGPT didn’t answer ${what}. Sign in again in a minute.`, { cause: e });
    }
  };

  return {
    client: {
      client_id: clientId,
      client_name: 'Swole',
      client_uri: o.publicUrl,
      redirect_uris: [returnTo],
      grant_types: ['authorization_code'],
      response_types: ['code'],
      scope: SCOPE,
      token_endpoint_auth_method: 'none',
    },
    begin() {
      const state = randomBytes(32).toString('base64url');
      const verifier = randomBytes(32).toString('base64url');
      const url = new URL(at('/api/auth/oauth2/authorize'));
      for (const [k, v] of Object.entries({
        response_type: 'code',
        client_id: clientId,
        redirect_uri: returnTo,
        scope: SCOPE,
        state,
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method: 'S256',
        resource,
      }))
        url.searchParams.set(k, v);
      return { url: url.toString(), state, verifier };
    },
    async read(code, verifier) {
      const signedIn = await call('the sign-in', at('/api/auth/oauth2/token'), {
        method: 'POST',
        headers: { accept: 'application/json' },
        body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: returnTo, client_id: clientId, code_verifier: verifier, resource }),
      });
      const token = tokenSchema.safeParse(await signedIn.json().catch(() => null));
      if (!signedIn.ok || !token.success) throw new SourceError('SwoleGPT didn’t accept that sign-in. Sign in once more.', { cause: { status: signedIn.status } });
      const answer = await call('with your records', at('/v1/export'), { headers: { accept: 'application/json', authorization: `Bearer ${token.data.access_token}` } });
      if (!answer.ok) throw new SourceError('SwoleGPT couldn’t give your records. Sign in again in a minute.', { cause: { status: answer.status } });
      try {
        return await within(answer, MOST_BYTES);
      } catch (e) {
        throw e instanceof SourceError ? e : new SourceError('SwoleGPT stopped halfway through your records. Sign in again in a minute.', { cause: e });
      }
    },
  };
}

/** The body as text, stopped as soon as it is too long. */
async function within(res: Response, most: number): Promise<string> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += part.byteLength;
    if (size > most) throw new SourceError('This account holds more than Swole can bring over at once.');
    parts.push(part);
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts));
}
