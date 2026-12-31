/**
 * What looks wrong on a screen, measured on the phone's own list of what it shows (`seen`): words cut, on top of each other or side by side
 * with no room between, a button's icon or a field's button off its middle, and an empty stretch at a page's end. Each answers with
 * the faults in words. A pixel or two is rounding.
 */
import { dp, H, runsOut, W } from './phone.mjs';

/** What is in front: a drawer or a dialog comes after the page behind it, from the "Close" that covers the whole screen on. */
export const inFront = (screen) => {
  const from = screen.findLastIndex((n) => n.says === 'Close' && n.x1 - n.x0 >= W - 2 && n.y1 - n.y0 > H * 0.8);
  // The places in the list are what holds what, so the rest is emptied rather than left out.
  return from < 0 ? screen : screen.map((n, i) => (i > from ? n : { ...n, text: '', says: '', press: false, kind: '', x0: 0, x1: 0, y0: 0, y1: 0, out: 0 }));
};
const TABS = /^(Network|Lifestyle|Dashboard|Progress|Library)(, \d+ new)?$/;
const name = (n) => `"${(n.text || n.says).slice(0, 30)}"`;
const across = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
const down = (a, b) => Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);

/** The list with each thing's place in it, so what holds what can be told. */
const tree = (screen) => {
  const all = screen.map((n, i) => ({ ...n, i }));
  const inside = (n, holder) => {
    for (let at = n.in; at >= 0; at = all[at]?.in ?? -1) if (at === holder.i) return true;
    return false;
  };
  const button = (n) => {
    for (let at = n; at; at = all[at.in]) if (at.press) return at;
    return null;
  };
  return { all, inside, button };
};
/** The tabs' pill, when it stands there: it floats over the page and is meant to. */
const pillOf = (all) => {
  const tabs = all.filter((n) => TABS.test(n.says) && n.y0 > H * 0.6);
  return tabs.length === 5 ? { y0: Math.min(...tabs.map((n) => n.y0)) - dp(8), y1: Math.max(...tabs.map((n) => n.y1)) + dp(8), tabs } : null;
};

export function crowded(screen) {
  const { all, inside, button } = tree(screen);
  // A header or a footer floats over what scrolls under it, and is meant to: only what moves together can lie on each other.
  const scrolled = all.filter((n) => /ScrollView|RecyclerView/.test(n.kind));
  const of = (n) => scrolled.findLast((s) => inside(n, s))?.i ?? -1;
  const pill = pillOf(all);
  const page = (n) => !pill || n.y1 <= pill.y0 || n.y0 >= pill.y1;
  const words = all.filter((n) => n.text.trim() && !/^0\s1\s2\s3/.test(n.text) && n.x1 > n.x0 && n.y1 > n.y0 && !n.kind.includes('EditText'));
  const out = [];
  for (const [i, a] of words.entries())
    for (const b of words.slice(i + 1)) {
      // The names on the pill stand clear of each other, not of the page under it.
      const both = page(a) && page(b);
      const names = pill && [a, b].every((n) => pill.tabs.some((x) => x.i === n.in || x.i === button(n)?.i));
      if (!both && !names) continue;
      if (!names && of(a) !== of(b)) continue;
      const [w, h] = [across(a, b), down(a, b)];
      if (h < Math.min(a.y1 - a.y0, b.y1 - b.y0) / 2) continue;
      // The same words read twice (a name and the box it lies in) are one thing.
      if (a.text === b.text && Math.abs(a.x - b.x) < 3) continue;
      if (w > dp(1.5)) out.push(`${name(a)} and ${name(b)} lie on each other`);
      else if (button(a) && button(b) && button(a).i !== button(b).i && -w < dp(4)) out.push(`${name(a)} and ${name(b)} have ${Math.round(-w)} px between them`);
    }
  return out;
}

/** An icon in the middle of its button; a button in a field as far from its top as from its end and foot. */
export function offCentre(screen) {
  const { all, inside } = tree(screen);
  const out = [];
  const near = dp(1.5);
  for (const b of all.filter((n) => n.press && !n.text && n.x1 - n.x0 <= dp(64) && Math.abs(n.x1 - n.x0 - (n.y1 - n.y0)) < near)) {
    // Half off the screen: a row that slides sideways, or the page's next thing.
    if (b.x0 <= 0 || b.x1 >= W - 1 || b.y1 >= H - 2) continue;
    const parts = all.filter((n) => inside(n, b) && n.x1 > n.x0 && n.y1 > n.y0 && !all.some((c) => c.in === n.i));
    // A count on its corner is meant to stand there, and a day's number leaves room for the mark over it.
    if (parts.length !== 1 || parts[0].text) continue;
    const [p] = parts;
    if (Math.abs(p.x - b.x) > near || Math.abs(p.y - b.y) > near) out.push(`${name(b)}: its icon is ${Math.round(p.x - b.x)}, ${Math.round(p.y - b.y)} px off its middle`);
  }
  for (const field of all.filter((n) => n.kind.includes('EditText'))) {
    const box = all[field.in];
    if (!box) continue;
    for (const b of all.filter((n) => n.press && inside(n, box) && n.x0 >= field.x1 - near && n.x1 <= box.x1 + near && !all[n.in]?.press && n.y1 <= box.y1 && n.y0 >= box.y0 && box.y1 - box.y0 < dp(200))) {
      const [top, end, foot] = [b.y0 - box.y0, box.x1 - b.x1, box.y1 - b.y1];
      if (Math.abs(end - foot) > near || (box.y1 - box.y0 < dp(60) && Math.abs(top - foot) > near)) out.push(`${name(b)} in ${name(field)}: ${top} px over it, ${end} beside it, ${foot} under it`);
    }
  }
  return out;
}

/** At a page's end: no more between its last thing and what stands at the foot than a card's own room and a gap. */
export function emptyEnd(screen, footer = dp(48)) {
  const { all } = tree(screen);
  const pill = pillOf(all);
  const foot = pill ? pill.y0 : H - footer;
  const last = Math.max(0, ...all.filter((n) => (n.text.trim() || n.press || /Image|Texture|Svg/.test(n.kind)) && n.y1 <= foot + 2 && n.x1 > n.x0 && !(pill && TABS.test(n.says))).map((n) => n.y1));
  const gap = foot - last;
  // A page shorter than the screen just ends.
  return gap > dp(64) && last > H * 0.6 ? [`${Math.round(gap / dp(1))} dp of nothing at the end`] : [];
}

export const wrong = (all, screen = inFront(all)) => [...runsOut(screen).map((w) => `cut: ${w}`), ...crowded(screen), ...offCentre(screen)];
