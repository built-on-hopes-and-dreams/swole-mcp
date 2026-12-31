/** What every page the API serves shares: the app's Volt look (VOLT_COLORS in packages/shared, ADR 0032, 0038) and safe text. */
import type { FastifyReply } from 'fastify';
import { VOLT_COLORS, VOLT_TINT, themeColors } from '@swole/shared';

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The headers of every page: it runs and shows only what `policy` allows, no other site can frame it, and it tells no site where you came from. */
export const pageHeaders = (reply: FastifyReply, policy: string) =>
  reply
    .header('content-security-policy', `default-src 'none'; style-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'; ${policy}`)
    .header('x-frame-options', 'DENY')
    .header('referrer-policy', 'no-referrer')
    .type('text/html; charset=utf-8');

/** Volt's palette, lines and glow from the shared theme framework (ADR 0038). */
const C = themeColors(VOLT_COLORS, VOLT_TINT);

export const PAGE_CSS = `:root{--canvas:${C.canvas};--surface:${C.surface};--raised:${C.raised};--line:${C.line};--edge:${C.edge};--ink:${C.ink};--muted:${C.inkMuted};--accent:${C.accent};--accent-end:${C.accentEnd};--glow:${C.glow};--gradient:115deg;--glow-sm:8px;--glow-md:14px;--glow-lg:22px;--stroke:1.5px;--on-accent:${C.onAccent};--danger:${C.danger}}
*{box-sizing:border-box}
html,body{margin:0;background:var(--canvas);color:var(--ink);font:16px/1.45 Barlow,"Segoe UI",Roboto,system-ui,sans-serif}
main{max-width:440px;margin:0 auto;padding:40px 24px 64px}
.brand{font:900 22px/1 Barlow,"Segoe UI",Roboto,system-ui,sans-serif;color:var(--accent);margin:0 0 40px}
.kicker{font:700 12px/1 Barlow,"Segoe UI",Roboto,system-ui,sans-serif;color:var(--accent);margin:0 0 8px}
h1{font-size:32px;line-height:1.06;margin:0 0 8px;font-weight:900}
.muted{color:var(--muted)}.small{font-size:13px}
button,.button{display:block;width:100%;padding:16px;border:0;border-radius:8px;background:linear-gradient(var(--gradient),var(--accent),var(--accent-end));box-shadow:0 0 var(--glow-lg) var(--glow);color:var(--on-accent);font:inherit;font-size:15px;font-weight:700;line-height:1;letter-spacing:.05em;text-transform:uppercase;cursor:pointer;text-align:center;text-decoration:none}
button:active,.button:active{background:var(--accent-end);box-shadow:0 0 var(--glow-sm) var(--glow)}
button.secondary,.button.secondary{background:transparent;box-shadow:none;color:var(--ink);border:var(--stroke) solid var(--edge)}
button.secondary:active,.button.secondary:active{background:var(--raised);border-color:var(--ink)}
button:disabled{opacity:.45;box-shadow:none;cursor:default}
.card{display:flex;flex-direction:column;gap:16px;text-align:center}.card h1,.card p{margin:0}.card h1{overflow-wrap:anywhere;margin-bottom:8px}
.logo{align-self:center;margin:24px 0 8px;border-radius:22px}`;
