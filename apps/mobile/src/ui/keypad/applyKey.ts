/**
 * What one keypad key does to a field: the same rules as a normal keyboard. A key replaces the
 * selected text (select-all after focus, or a part the user selected); with no selection it acts
 * at the caret. Pure, so it is unit-tested (applyKey.test.ts) and shared by every keypad field.
 */
export type KeypadKey = `${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}` | 'dot' | 'sep' | 'back' | 'clear' | 'up' | 'down';

export interface Selection {
  start: number;
  end: number;
}
export interface Edit {
  text: string;
  selection: Selection;
}

export const MAX_CHARS = 7;

const at = (text: string, caret: number): Edit => ({ text, selection: { start: caret, end: caret } });

export function applyKey(text: string, sel: Selection, key: KeypadKey, step: number, decimal: boolean): Edit {
  const start = Math.max(0, Math.min(sel.start, sel.end, text.length));
  const end = Math.min(text.length, Math.max(sel.start, sel.end));
  const before = text.slice(0, start);
  const after = text.slice(end);
  const insert = (s: string): Edit => {
    const next = before + s + after;
    if (next.length > MAX_CHARS) return { text, selection: { start, end } };
    // "0" then "5" reads 5, like a calculator (never "05").
    if (/^0\d/.test(next)) return at(next.slice(1), Math.max(0, start + s.length - 1));
    return at(next, start + s.length);
  };

  switch (key) {
    case 'clear':
      return at('', 0);
    case 'back':
      if (start !== end) return at(before + after, start);
      if (start === 0) return at(text, 0);
      return at(text.slice(0, start - 1) + after, start - 1);
    case 'dot':
      if (!decimal || (before + after).includes('.')) return { text, selection: { start, end } };
      return before === '' ? insert('0.') : insert('.');
    case 'sep':
      // separates parts ("5 11"); never leading, never doubled
      if (before === '' || before.endsWith(' ') || after.startsWith(' ')) return { text, selection: { start, end } };
      return insert(' ');
    case 'up':
    case 'down': {
      const n = Number(text.replace(',', '.')) || 0;
      const next = String(Math.max(0, Math.round((n + (key === 'up' ? step : -step)) * 100) / 100));
      return at(next, next.length);
    }
    default:
      return insert(key);
  }
}

/** Text typed or pasted from a hardware keyboard / clipboard: keep only what the pad could type. */
export function sanitizeCell(raw: string, extra: 'dot' | 'sep' | null): string {
  let s = raw.replace(',', '.').replace(/[\r\n]/g, '');
  s = s.replace(extra === 'dot' ? /[^0-9.]/g : extra === 'sep' ? /[^0-9 ]/g : /[^0-9]/g, '');
  if (extra === 'dot') {
    const i = s.indexOf('.');
    if (i >= 0) s = s.slice(0, i + 1) + s.slice(i + 1).replace(/\./g, '');
  }
  if (extra === 'sep') s = s.replace(/^ +/, '').replace(/ {2,}/g, ' ');
  return s.slice(0, MAX_CHARS);
}
