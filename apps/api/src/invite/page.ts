// The page behind an invite link (ADR 0111): who invited you, a button that opens Swole, one that gets it.
import { inviteAppLink } from '@swole/shared';
import { esc } from '../web/page.js';
import { CSS_PATH, LOGO_PATH } from '../web/routes.js';

export const GET_APP_PATH = '/get';

const page = (o: { title: string; site: string; body: string; card?: string }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(o.title)}</title>
<meta property="og:site_name" content="Swole">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(o.title)}">
<meta property="og:description" content="Open their profile, or get the app.">
<meta property="og:image" content="${esc(o.site + LOGO_PATH)}">
<meta property="og:image:width" content="400">
<meta property="og:image:height" content="400">
<link rel="icon" href="${LOGO_PATH}">
<link rel="stylesheet" href="${CSS_PATH}">
</head>
<body>
<main class="card">
  <img class="logo" src="${LOGO_PATH}" alt="Swole" width="96" height="96">
  ${o.body}
</main>
</body>
</html>`;

const getApp = (label: string) => `<a class="button secondary" href="${GET_APP_PATH}">${label}</a>`;

/** Only the username the link already holds: whether that account exists is never said. */
export function inviteHtml(o: { username: string; site: string; apple: boolean }): string {
  const title = `@${o.username} invited you to Swole`;
  return page({
    title,
    site: o.site,
    body: o.apple
      ? `<h1>${esc(title)}</h1>
  <p class="muted">Swole is on Android for now.</p>`
      : `<h1>${esc(title)}</h1>
  <a class="button" href="${esc(inviteAppLink(o.username))}">Open in Swole</a>
  ${getApp('Get the app')}
  <p class="muted small">New to Swole? Get the app, open the downloaded file to install it, then tap the invite link again.</p>`,
  });
}

export const brokenInviteHtml = (site: string) => page({ title: "This invite link isn't complete", site, body: `<h1>This invite link isn&#39;t complete</h1>
  <p class="muted">Ask your friend to send it again.</p>` });

export const noAppHtml = (site: string) => page({ title: "The app can't be downloaded right now", site, body: `<h1>The app can&#39;t be downloaded right now</h1>
  ${getApp('Try again')}` });
