/**
 * A stand-in for SwoleGPT, for tests and the phone rounds: the four doors the import uses, for one made-up
 * account. Its sign-in page asks nothing and goes straight back.
 *   node --conditions=@swole/source --import tsx apps/api/src/swolegpt/stand-in.ts <port>
 */
import { createHash, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { pathToFileURL } from 'node:url';
import { everydayAccount } from './sample-account.js';

export function standIn(account: () => unknown): Server {
  const codes = new Map<string, { challenge: string; client: string; back: string }>();
  const tokens = new Set<string>();
  return createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://stand-in');
    const json = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    if (url.pathname === '/api/auth/oauth2/authorize') {
      const q = url.searchParams;
      if (q.get('scope') !== 'swole:export' || q.get('code_challenge_method') !== 'S256' || !q.get('resource')?.endsWith('/mcp')) return json(400, { error: 'invalid_request' });
      const code = randomUUID();
      codes.set(code, { challenge: q.get('code_challenge')!, client: q.get('client_id')!, back: q.get('redirect_uri')! });
      const back = new URL(q.get('redirect_uri')!);
      back.searchParams.set('code', code);
      back.searchParams.set('state', q.get('state')!);
      return res.writeHead(302, { location: back.toString() }).end();
    }
    if (url.pathname === '/api/auth/oauth2/token') {
      let body = '';
      for await (const part of req) body += part;
      const form = new URLSearchParams(body);
      const asked = codes.get(form.get('code') ?? '');
      codes.delete(form.get('code') ?? '');
      if (!asked || asked.client !== form.get('client_id') || asked.back !== form.get('redirect_uri') || createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url') !== asked.challenge)
        return json(400, { error: 'invalid_grant' });
      const token = randomUUID();
      tokens.add(token);
      return json(200, { access_token: token, token_type: 'Bearer', expires_in: 3600 });
    }
    if (url.pathname === '/v1/export') {
      if (!tokens.has((req.headers.authorization ?? '').replace('Bearer ', ''))) return json(401, { error: 'invalid_token' });
      return json(200, account());
    }
    return json(404, { error: 'not_found' });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const account = everydayAccount(Date.now(), 20);
  standIn(() => account).listen(Number(process.argv[2]), '127.0.0.1');
}
