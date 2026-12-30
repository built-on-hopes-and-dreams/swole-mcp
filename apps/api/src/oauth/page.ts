// The consent page agents' sign-in lands on (ADR 0026). Plain HTML, CSS and JS served by the API:
// no build step, no third-party scripts. Colours and type follow the app's Volt theme (VOLT_COLORS in packages/shared, ADR 0032, 0038).
import { AGENT_SCOPES, SCOPE_LABELS, SCOPE_REQUIRES, VOLT_COLORS, VOLT_TINT, themeColors } from '@swole/shared';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function consentHtml(cfg: { supabaseUrl: string; publishableKey: string; publicUrl: string }): string {
  const scopes = AGENT_SCOPES.map(
    (s) => `<label class="scope${s === 'read' ? ' fixed' : ''}">
        <input type="checkbox" role="switch" name="scope" value="${s}"${s === 'read' ? ' checked disabled' : ''}${SCOPE_REQUIRES[s] ? ` data-requires="${SCOPE_REQUIRES[s]}"` : ''}>
        <span><b>${esc(SCOPE_LABELS[s].label)}</b><small>${esc(SCOPE_LABELS[s].detail)}</small></span>
      </label>`,
  ).join('\n      ');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>Connect an agent · Swole</title>
<link rel="stylesheet" href="/oauth/consent.css">
<script src="/oauth/consent.js" defer></script>
</head>
<body data-supabase="${esc(cfg.supabaseUrl)}" data-key="${esc(cfg.publishableKey)}" data-base="${esc(cfg.publicUrl)}">
<main>
  <p class="brand">SWOLE</p>
  <section id="loading"><p class="muted">Loading…</p></section>

  <section id="signin" hidden>
    <h1>Sign in to connect an agent</h1>
    <p class="muted">Use the account you use in the Swole app.</p>
    <button id="google" class="secondary" type="button">Continue with Google</button>
    <form id="password">
      <label>Email<input name="email" type="email" autocomplete="email" required></label>
      <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
      <button type="submit">Sign in</button>
    </form>
  </section>

  <section id="consent" hidden>
    <p class="kicker">Connect</p>
    <h1 id="client-name"></h1>
    <p class="muted" id="client-site"></p>
    <p>wants to work with your training as <b id="who"></b>. Pick what it may do. You can change this or disconnect it any time in the app under Profile, Connected agents.</p>
    <form id="scopes">
      ${scopes}
      <p class="muted small">It only ever acts when you ask it to. Every change it makes is logged and can be undone.</p>
      <div class="row">
        <button type="submit" id="allow">Allow</button>
        <button type="button" id="deny" class="secondary">Don't allow</button>
      </div>
    </form>
  </section>

  <section id="done" hidden><h1 id="done-title"></h1><p class="muted" id="done-text"></p></section>
  <p id="error" class="error" role="alert" hidden></p>
</main>
</body>
</html>`;
}

/** Volt's palette, lines and glow from the shared theme framework (ADR 0038). */
const C = themeColors(VOLT_COLORS, VOLT_TINT);

export const CONSENT_CSS = `:root{--canvas:${C.canvas};--surface:${C.surface};--raised:${C.raised};--line:${C.line};--edge:${C.edge};--ink:${C.ink};--muted:${C.inkMuted};--accent:${C.accent};--accent-end:${C.accentEnd};--glow:${C.glow};--gradient:115deg;--glow-sm:8px;--glow-md:14px;--glow-lg:22px;--stroke:1.5px;--on-accent:${C.onAccent};--danger:${C.danger}}
*{box-sizing:border-box}
html,body{margin:0;background:var(--canvas);color:var(--ink);font:16px/1.45 Barlow,"Segoe UI",Roboto,system-ui,sans-serif}
main{max-width:440px;margin:0 auto;padding:40px 24px 64px}
.brand{font:900 22px/1 Barlow,"Segoe UI",Roboto,system-ui,sans-serif;color:var(--accent);margin:0 0 40px}
.kicker{font:700 12px/1 Barlow,"Segoe UI",Roboto,system-ui,sans-serif;color:var(--accent);margin:0 0 8px}
h1{font-size:32px;line-height:1.06;margin:0 0 8px;font-weight:900}
.muted{color:var(--muted)}.small{font-size:13px}
label{display:block;margin:0 0 16px;font-size:14px;color:var(--muted)}
input[type=email],input[type=password]{display:block;width:100%;margin-top:6px;padding:12px;border:var(--stroke) solid var(--edge);border-radius:8px;background:var(--surface);color:var(--ink);font:inherit}
input[type=email]:focus,input[type=password]:focus{outline:none;border-color:var(--accent);box-shadow:0 0 var(--glow-md) var(--glow)}
button{display:block;width:100%;padding:16px;border:0;border-radius:8px;background:linear-gradient(var(--gradient),var(--accent),var(--accent-end));box-shadow:0 0 var(--glow-lg) var(--glow);color:var(--on-accent);font:700 15px/1 inherit;letter-spacing:.05em;text-transform:uppercase;cursor:pointer}
button:active{background:var(--accent-end);box-shadow:0 0 var(--glow-sm) var(--glow)}
button.secondary{background:transparent;box-shadow:none;color:var(--ink);border:var(--stroke) solid var(--edge)}
button.secondary:active{background:var(--raised);border-color:var(--ink)}
button:disabled{opacity:.45;box-shadow:none;cursor:default}
#google{margin:24px 0}
.scope{display:flex;flex-direction:row-reverse;justify-content:space-between;gap:16px;align-items:center;padding:14px 0;border-top:1px solid var(--line);margin:0;color:var(--ink)}
.scope input{appearance:none;flex:none;position:relative;width:52px;height:32px;margin:0;border:var(--stroke) solid var(--edge);border-radius:16px;background:transparent;cursor:pointer;transition:background .2s,border-color .2s}
.scope input::before{content:"";position:absolute;top:calc(5px - var(--stroke));left:calc(5px - var(--stroke));width:22px;height:22px;border-radius:50%;background:var(--muted);transition:transform .2s,background .2s}
.scope input:checked{background:var(--accent);border-color:var(--accent)}
.scope input:checked::before{transform:translateX(20px);background:var(--on-accent)}
.scope input:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
.scope input:disabled{cursor:default}
@media (forced-colors:active){.scope input{appearance:auto}.scope input::before{content:none}}
@media (prefers-reduced-motion:reduce){.scope input,.scope input::before{transition:none}}
.scope b{display:block;font-weight:600}.scope small{display:block;color:var(--muted);font-size:13px}
.scope.fixed{opacity:.8}
.row{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:24px}
.error{color:var(--danger);margin-top:24px}`;

/** Runs in the browser. Session lives in sessionStorage only (this tab), never in a cookie. */
export const CONSENT_JS = `(() => {
  const body = document.body;
  const SUPABASE = body.dataset.supabase, KEY = body.dataset.key, BASE = body.dataset.base;
  const $ = (id) => document.getElementById(id);
  const show = (id) => { for (const s of ['loading', 'signin', 'consent', 'done']) $(s).hidden = s !== id; };
  const fail = (msg) => { $('error').textContent = msg; $('error').hidden = false; };
  const store = window.sessionStorage;
  const url = new URL(window.location.href);

  const authId = url.searchParams.get('authorization_id') || store.getItem('swole.authorization_id');
  if (url.searchParams.get('authorization_id')) store.setItem('swole.authorization_id', authId);

  async function auth(path, init = {}) {
    const res = await fetch(SUPABASE + '/auth/v1' + path, { ...init, headers: { apikey: KEY, 'Content-Type': 'application/json', ...(init.headers || {}) } });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const err = new Error((data && (data.msg || data.error_description || data.message)) || 'Sign-in failed (' + res.status + ')');
      err.status = res.status;
      throw err;
    }
    return data;
  }
  const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');

  async function google() {
    const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
    store.setItem('swole.verifier', verifier);
    const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
    const back = BASE + '/oauth/consent';
    window.location.assign(SUPABASE + '/auth/v1/authorize?provider=google&redirect_to=' + encodeURIComponent(back) + '&code_challenge=' + challenge + '&code_challenge_method=s256');
  }

  async function session() {
    const code = url.searchParams.get('code');
    if (code && store.getItem('swole.verifier')) {
      const s = await auth('/token?grant_type=pkce', { method: 'POST', body: JSON.stringify({ auth_code: code, code_verifier: store.getItem('swole.verifier') }) });
      store.removeItem('swole.verifier');
      store.setItem('swole.token', s.access_token);
      history.replaceState(null, '', '/oauth/consent');
    }
    const err = url.searchParams.get('error_description');
    if (err) fail(err);
    return store.getItem('swole.token');
  }

  async function consent(token) {
    let a;
    try {
      a = await auth('/oauth/authorizations/' + encodeURIComponent(authId), { headers: { Authorization: 'Bearer ' + token } });
    } catch (e) {
      // A token Supabase no longer accepts (expired or signed out): sign in again. Anything else
      // (such as a request that belongs to another account) is shown as it is.
      if (e.status === 401) { store.removeItem('swole.token'); return start(); }
      throw e;
    }
    if (!a.authorization_id && a.redirect_url) return window.location.assign(a.redirect_url);
    $('client-name').textContent = a.client.name || 'An agent';
    // Where the access is sent, not the site the agent says it is: an agent picks its own
    // name and site at registration, but the redirect is where the sign-in really goes.
    let site = '';
    try { site = new URL(a.redirect_uri).host; } catch {}
    $('client-site').textContent = site ? 'Access goes to ' + site : '';
    $('who').textContent = (a.user && a.user.email) || 'you';
    show('consent');
    // A scope that needs another (data-requires) brings it along, and leaving the needed one drops those that need it.
    const boxes = [...document.querySelectorAll('input[name=scope]')];
    for (const box of boxes)
      box.addEventListener('change', () => {
        if (box.checked && box.dataset.requires) boxes.forEach((b) => { if (b.value === box.dataset.requires) b.checked = true; });
        if (!box.checked) boxes.forEach((b) => { if (b.dataset.requires === box.value) b.checked = false; });
      });
    const decide = async (action) => {
      $('allow').disabled = $('deny').disabled = true;
      $('error').hidden = true;
      try {
        const scopes = [...document.querySelectorAll('input[name=scope]:checked')].map((i) => i.value);
        const res = await fetch(BASE + '/oauth/approve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
          body: JSON.stringify({ authorizationId: authId, action, scopes }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error((data && data.message) || 'Something went wrong (' + res.status + ')');
        store.removeItem('swole.authorization_id');
        store.removeItem('swole.token');
        $('done-title').textContent = action === 'approve' ? 'Connected' : 'Not connected';
        $('done-text').textContent = 'Returning you to ' + (a.client.name || 'the agent') + '…';
        show('done');
        window.location.assign(data.redirectUrl);
      } catch (e) {
        fail(e.message);
        $('allow').disabled = $('deny').disabled = false;
      }
    };
    $('scopes').onsubmit = (e) => { e.preventDefault(); decide('approve'); };
    $('deny').onclick = () => decide('deny');
  }

  async function start() {
    if (!authId) { show('done'); $('done-title').textContent = 'Nothing to approve'; $('done-text').textContent = 'Start connecting from your agent (for example, add Swole as a connector in Claude).'; return; }
    const token = await session();
    if (token) return consent(token);
    show('signin');
    $('google').onclick = () => google().catch((e) => fail(e.message));
    $('password').onsubmit = async (e) => {
      e.preventDefault();
      $('error').hidden = true;
      const f = new FormData(e.target);
      try {
        const s = await auth('/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email: f.get('email'), password: f.get('password') }) });
        store.setItem('swole.token', s.access_token);
        await consent(s.access_token);
      } catch (err) { fail(err.message); }
    };
  }

  start().catch((e) => { show('signin'); fail(e.message); });
})();`;
