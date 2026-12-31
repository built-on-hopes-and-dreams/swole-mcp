import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import { USERNAME_PATTERN, appReleaseSchema, inviteLink } from '@swole/shared';
import { pageHeaders } from '../web/page.js';
import { GET_APP_PATH, brokenInviteHtml, inviteHtml, noAppHtml } from './page.js';

/** The Android app these links belong to: its name, and the certificate every build is signed with (public, in the file itself). */
export const ANDROID_APP = {
  package_name: 'com.swolemcp.app',
  sha256_cert_fingerprints: ['EA:0B:5F:F3:CD:04:7B:14:68:96:6B:6C:51:27:00:47:F7:00:1A:24:A0:ED:49:51:FA:F8:B5:15:54:86:5A:E3'],
};

/** How long the newest build's address is kept before GitHub is asked again. */
const RELEASE_KEPT_MS = 5 * 60_000;

/** The newest Android build's file, from the release every app reads (ADR 0085). Many at once share one question. */
export function newestApp(releaseUrl: string, get: typeof fetch, now: () => number = Date.now): () => Promise<string> {
  let kept: { at: number; url: Promise<string> } | null = null;
  const ask = async () => {
    const res = await get(releaseUrl, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`the release answered ${res.status}`);
    return appReleaseSchema.parse(await res.json()).apk.url;
  };
  return () => {
    if (kept && now() - kept.at < RELEASE_KEPT_MS) return kept.url;
    const mine = { at: now(), url: ask() };
    kept = mine;
    // An answer that failed isn't kept: the next tap asks again.
    mine.url.catch(() => {
      if (kept === mine) kept = null;
    });
    return mine.url;
  };
}

/**
 * Invite links (ADR 0111): a page anyone can open, for a friend with Swole or without. Public, and it reads nothing of anyone:
 * the username is the one in the link. Once links live on Swole's own site, those shared before go on to it for good.
 */
export const inviteRoutes =
  (o: { publicUrl: string; site: string | null; app: () => Promise<string> }): FastifyPluginAsync =>
  async (app) => {
    const site = o.site ?? o.publicUrl;
    const html = (reply: FastifyReply) => pageHeaders(reply, "img-src 'self'").header('cache-control', 'no-cache');

    // Everything under /u/ is an invite, or a broken one that says so: a chat may cut a link short or end it with a slash.
    app.get<{ Params: { '*': string } }>('/u/*', async (req, reply) => {
      const username = req.params['*'].replace(/\/$/, '').toLowerCase();
      if (!USERNAME_PATTERN.test(username)) return html(reply).code(404).send(brokenInviteHtml(site));
      if (o.site && req.host !== new URL(o.site).host) return reply.redirect(inviteLink(username, o.publicUrl, o.site), 301);
      return html(reply)
        .header('vary', 'user-agent')
        .send(inviteHtml({ username, site, apple: /iPhone|iPad|iPod/.test(req.headers['user-agent'] ?? '') }));
    });

    // Android reads this when it installs the app, and from then on opens invites in it with no page between (ADR 0116).
    app.get('/.well-known/assetlinks.json', async () => [
      { relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', ...ANDROID_APP } },
    ]);

    app.get(GET_APP_PATH, async (req, reply) => {
      try {
        return reply.header('cache-control', 'no-store').redirect(await o.app(), 302);
      } catch (err) {
        req.log.error({ err }, "couldn't find the newest app to send someone to");
        return html(reply).code(502).send(noAppHtml(site));
      }
    });
  };
