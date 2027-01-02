/**
 * The API as the app that is live now knows it, for a release that raises SYNC_PROTOCOL (ADR 0085): passes everything on to this
 * commit's API, and says the live app's number wherever this one's stands. So a round can start as people do, with a phone that is
 * up to date today, and meet the new server afterwards.
 */
import { createServer, request } from 'node:http';

const PORT = 3001;
export async function oldServer(speaks, now) {
  const server = createServer((req, res) => {
    const parts = [];
    req.on('data', (d) => parts.push(d));
    req.on('end', () => {
      const body = Buffer.concat(parts);
      const json = /json/.test(req.headers['content-type'] ?? '') && !req.headers['content-encoding'];
      const sent = json ? Buffer.from(body.toString().replaceAll(`"protocol":${speaks}`, `"protocol":${now}`)) : body;
      const headers = { ...req.headers, ...(req.headers['swole-protocol'] && { 'swole-protocol': String(now) }), ...(sent.length && { 'content-length': String(sent.length) }) };
      const on = request({ host: '127.0.0.1', port: 3000, path: req.url, method: req.method, headers }, (r) => (res.writeHead(r.statusCode, r.headers), r.pipe(res)));
      on.on('error', () => res.destroy());
      on.end(sent);
    });
  });
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  return { port: PORT, stop: () => (server.closeAllConnections(), server.close()) };
}
