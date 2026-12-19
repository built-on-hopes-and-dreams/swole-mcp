// Postgres expressions as `pg_get_constraintdef`, `pg_get_expr` and `pg_get_indexdef` print them,
// parsed into a small tree and written out again as SQLite SQL and as a TypeScript evaluator
// (build spec §10.3, the constraint grammar). An expression outside the grammar throws, so
// `npm run db:gen` fails instead of dropping a rule.
//
// Grammar: comparisons, `= ANY (ARRAY[…])` (the deparsed `in`), `char_length`, `btrim`,
// `x = btrim(x)`, `is [not] null`, `num_nonnulls`, regex `~`, `like` (`~~`), `x & n <> 0`,
// `< 'Infinity'` / `> '-Infinity'`, the local date `((t AT TIME ZONE 'UTC') + off * interval '1 minute')::date`,
// `and`/`or`/`not`, plus what the baseline also uses: `split_part(x, '/', 1)`, `||` of columns and
// strings, `coalesce`, `lower` (indexes), the generated `CASE WHEN x LIKE 'cat-%' THEN … ELSE owner_id END`,
// `trunc(x)` (whole numbers) and `timestamp + 'HH:MM:SS'::interval` (the 24-hour workout rule).

export type Node =
  | { k: 'col'; name: string }
  | { k: 'str'; v: string }
  | { k: 'num'; v: number }
  | { k: 'bool'; v: boolean }
  | { k: 'null' }
  | { k: 'cast'; e: Node; type: string }
  | { k: 'call'; fn: string; args: Node[] }
  | { k: 'bin'; op: string; l: Node; r: Node }
  | { k: 'not'; e: Node }
  | { k: 'isnull'; e: Node; not: boolean }
  | { k: 'any'; l: Node; list: Node[] }
  | { k: 'case'; whens: [Node, Node][]; else: Node | null }
  | { k: 'attz'; e: Node; zone: Node }
  | { k: 'localDate'; ts: Node; off: Node };

// ── tokenizer ─────────────────────────────────────────────────────────────────

type Tok = { t: 'id' | 'qid' | 'str' | 'num' | 'op' | 'p'; v: string };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) {
      i++;
    } else if (c === "'") {
      let v = '';
      i++;
      for (;;) {
        if (i >= src.length) throw new Error(`unterminated string in ${src}`);
        if (src[i] === "'" && src[i + 1] === "'") {
          v += "'";
          i += 2;
        } else if (src[i] === "'") {
          i++;
          break;
        } else v += src[i++];
      }
      out.push({ t: 'str', v });
    } else if (c === '"') {
      const j = src.indexOf('"', i + 1);
      out.push({ t: 'qid', v: src.slice(i + 1, j) });
      i = j + 1;
    } else if (/[0-9]/.test(c)) {
      const m = /^[0-9]+(\.[0-9]+)?(e[+-]?[0-9]+)?/i.exec(src.slice(i))!;
      out.push({ t: 'num', v: m[0] });
      i += m[0].length;
    } else if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))!;
      out.push({ t: 'id', v: m[0] });
      i += m[0].length;
    } else if ('(),[]'.includes(c)) {
      out.push({ t: 'p', v: c });
      i++;
    } else {
      const m = /^(::|<>|<=|>=|!~~|~~|!~|\|\||[=<>~&+\-*\/])/.exec(src.slice(i));
      if (!m) throw new Error(`unexpected "${c}" in ${src}`);
      out.push({ t: 'op', v: m[0] });
      i += m[0].length;
    }
  }
  return out;
}

// ── parser (Postgres operator precedence) ────────────────────────────────────

const TYPE_WORDS: Record<string, string[]> = {
  double: ['precision'],
  timestamp: ['with', 'time', 'zone'],
  time: ['without', 'time', 'zone'],
  character: ['varying'],
};

export function parse(src: string): Node {
  const toks = tokenize(src);
  let p = 0;
  const peek = (o = 0) => toks[p + o];
  const isKw = (w: string, o = 0) => peek(o)?.t === 'id' && peek(o)!.v.toUpperCase() === w;
  const isOp = (v: string) => peek()?.t === 'op' && peek()!.v === v;
  const isP = (v: string) => peek()?.t === 'p' && peek()!.v === v;
  const fail = (what: string): never => {
    throw new Error(`outside the constraint grammar (${what}) at token ${p} in: ${src}`);
  };
  const expectP = (v: string) => (isP(v) ? p++ : fail(`expected ${v}`));
  const kw = (w: string) => (isKw(w) ? p++ : fail(`expected ${w}`));

  function typeName(): string {
    const first = peek();
    if (first?.t !== 'id') return fail('type name');
    p++;
    const words = [first.v.toLowerCase()];
    const more = TYPE_WORDS[words[0]!];
    if (more && isKw(more[0]!.toUpperCase())) for (const w of more) words.push(toks[p++]!.v.toLowerCase());
    return words.join(' ');
  }

  const orExpr = (): Node => {
    let l = andExpr();
    while (isKw('OR')) {
      p++;
      l = { k: 'bin', op: 'OR', l, r: andExpr() };
    }
    return l;
  };
  const andExpr = (): Node => {
    let l = notExpr();
    while (isKw('AND')) {
      p++;
      l = { k: 'bin', op: 'AND', l, r: notExpr() };
    }
    return l;
  };
  const notExpr = (): Node => {
    if (isKw('NOT')) {
      p++;
      return { k: 'not', e: notExpr() };
    }
    return isExpr();
  };
  const isExpr = (): Node => {
    let l = cmpExpr();
    while (isKw('IS')) {
      p++;
      const not = isKw('NOT') ? (p++, true) : false;
      kw('NULL');
      l = { k: 'isnull', e: l, not };
    }
    return l;
  };
  const cmpExpr = (): Node => {
    let l = likeExpr();
    while (peek()?.t === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(peek()!.v)) {
      const op = toks[p++]!.v;
      if (op === '=' && isKw('ANY')) {
        p++;
        expectP('(');
        kw('ARRAY');
        expectP('[');
        const list: Node[] = [];
        for (;;) {
          list.push(orExpr());
          if (isP(',')) p++;
          else break;
        }
        expectP(']');
        expectP(')');
        l = { k: 'any', l, list };
      } else l = { k: 'bin', op, l, r: likeExpr() };
    }
    return l;
  };
  const likeExpr = (): Node => {
    let l = otherExpr();
    while (isOp('~~') || isOp('!~~')) {
      const op = toks[p++]!.v;
      l = { k: 'bin', op, l, r: otherExpr() };
    }
    return l;
  };
  const otherExpr = (): Node => {
    let l = addExpr();
    while (isOp('||') || isOp('&') || isOp('~') || isOp('!~')) {
      const op = toks[p++]!.v;
      l = { k: 'bin', op, l, r: addExpr() };
    }
    return l;
  };
  const addExpr = (): Node => {
    let l = mulExpr();
    while (isOp('+') || isOp('-')) {
      const op = toks[p++]!.v;
      l = { k: 'bin', op, l, r: mulExpr() };
    }
    return l;
  };
  const mulExpr = (): Node => {
    let l = atExpr();
    while (isOp('*') || isOp('/')) {
      const op = toks[p++]!.v;
      l = { k: 'bin', op, l, r: atExpr() };
    }
    return l;
  };
  const atExpr = (): Node => {
    let l = unary();
    while (isKw('AT') && isKw('TIME', 1) && isKw('ZONE', 2)) {
      p += 3;
      l = { k: 'attz', e: l, zone: unary() };
    }
    return l;
  };
  const unary = (): Node => {
    if (isOp('-')) {
      p++;
      const e = unary();
      if (e.k === 'num') return { k: 'num', v: -e.v };
      return { k: 'bin', op: '-', l: { k: 'num', v: 0 }, r: e };
    }
    return postfix();
  };
  const postfix = (): Node => {
    let e = primary();
    while (isOp('::')) {
      p++;
      e = { k: 'cast', e, type: typeName() };
    }
    return e;
  };
  const primary = (): Node => {
    const t = peek();
    if (!t) return fail('unexpected end');
    if (t.t === 'p' && t.v === '(') {
      p++;
      const e = orExpr();
      expectP(')');
      return e;
    }
    if (t.t === 'str') {
      p++;
      return { k: 'str', v: t.v };
    }
    if (t.t === 'num') {
      p++;
      return { k: 'num', v: Number(t.v) };
    }
    if (t.t === 'qid') {
      p++;
      return { k: 'col', name: t.v };
    }
    if (t.t === 'id') {
      const up = t.v.toUpperCase();
      if (up === 'NULL') return (p++, { k: 'null' });
      if (up === 'TRUE' || up === 'FALSE') return (p++, { k: 'bool', v: up === 'TRUE' });
      if (up === 'CASE') {
        p++;
        const whens: [Node, Node][] = [];
        while (isKw('WHEN')) {
          p++;
          const c = orExpr();
          kw('THEN');
          whens.push([c, orExpr()]);
        }
        let els: Node | null = null;
        if (isKw('ELSE')) {
          p++;
          els = orExpr();
        }
        kw('END');
        return { k: 'case', whens, else: els };
      }
      p++;
      if (isP('(')) {
        p++;
        const args: Node[] = [];
        if (!isP(')')) {
          for (;;) {
            args.push(orExpr());
            if (isP(',')) p++;
            else break;
          }
        }
        expectP(')');
        return { k: 'call', fn: t.v.toLowerCase(), args };
      }
      return { k: 'col', name: t.v };
    }
    return fail(`token ${t.v}`);
  };

  const e = orExpr();
  if (p !== toks.length) fail('trailing tokens');
  return normalize(e);
}

/** A CHECK constraint's definition ("CHECK (…)") parsed. */
export const parseCheck = (def: string): Node => {
  const m = /^CHECK \((.*)\)( NOT VALID)?$/s.exec(def.trim());
  if (!m) throw new Error(`not a CHECK: ${def}`);
  return parse(m[1]!);
};

const NUMERIC = new Set(['double precision', 'real', 'integer', 'smallint', 'bigint', 'numeric']);

/** Literal casts become plain literals; the local-date shape becomes one node. */
function normalize(n: Node): Node {
  switch (n.k) {
    case 'cast': {
      const e = normalize(n.e);
      if (e.k === 'str' && NUMERIC.has(n.type)) {
        const v = e.v === 'Infinity' ? Infinity : e.v === '-Infinity' ? -Infinity : Number(e.v);
        if (Number.isNaN(v)) throw new Error(`bad number ${e.v}`);
        return { k: 'num', v };
      }
      if (e.k === 'num' && NUMERIC.has(n.type)) return e;
      if (e.k === 'str' && ['text', 'uuid', 'date'].includes(n.type)) return e;
      if (n.type === 'date') {
        // ((t AT TIME ZONE 'UTC') + (off * '00:01:00'::interval))::date
        if (e.k === 'bin' && e.op === '+' && e.l.k === 'attz' && e.l.zone.k === 'str' && e.l.zone.v === 'UTC' && e.r.k === 'bin' && e.r.op === '*') {
          const iv = e.r.r;
          if (iv.k === 'cast' && iv.type === 'interval' && iv.e.k === 'str' && iv.e.v === '00:01:00') {
            const off = e.r.l.k === 'cast' && NUMERIC.has(e.r.l.type) ? e.r.l.e : e.r.l;
            return { k: 'localDate', ts: e.l.e, off };
          }
        }
      }
      return { ...n, e };
    }
    case 'call':
      return { ...n, args: n.args.map(normalize) };
    case 'bin':
      return { ...n, l: normalize(n.l), r: normalize(n.r) };
    case 'not':
      return { ...n, e: normalize(n.e) };
    case 'isnull':
      return { ...n, e: normalize(n.e) };
    case 'any':
      return { ...n, l: normalize(n.l), list: n.list.map(normalize) };
    case 'case':
      return { ...n, whens: n.whens.map(([c, v]) => [normalize(c), normalize(v)] as [Node, Node]), else: n.else ? normalize(n.else) : null };
    case 'attz':
      return { ...n, e: normalize(n.e), zone: normalize(n.zone) };
    default:
      return n;
  }
}

/** Every column an expression reads, in first-use order. */
export function columnsOf(n: Node, out: string[] = []): string[] {
  const visit = (x: Node) => {
    switch (x.k) {
      case 'col':
        if (!out.includes(x.name)) out.push(x.name);
        break;
      case 'cast':
      case 'not':
      case 'isnull':
        visit(x.e);
        break;
      case 'call':
        x.args.forEach(visit);
        break;
      case 'bin':
        visit(x.l);
        visit(x.r);
        break;
      case 'any':
        visit(x.l);
        x.list.forEach(visit);
        break;
      case 'case':
        x.whens.forEach(([c, v]) => (visit(c), visit(v)));
        if (x.else) visit(x.else);
        break;
      case 'attz':
        visit(x.e);
        break;
      case 'localDate':
        visit(x.ts);
        visit(x.off);
        break;
    }
  };
  visit(n);
  return out;
}

/** `x + 'HH:MM:SS'::interval` as seconds (the only interval arithmetic in the grammar), else null. */
export function intervalSeconds(n: Node): number | null {
  if (n.k !== 'bin' || n.op !== '+' || n.r.k !== 'cast' || n.r.type !== 'interval' || n.r.e.k !== 'str') return null;
  const m = /^(\d+):(\d{2}):(\d{2})$/.exec(n.r.e.v);
  if (!m) throw new Error(`interval ${n.r.e.v} outside the constraint grammar`);
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

/** The parts of a top-level AND chain. */
export const conjuncts = (n: Node): Node[] => (n.k === 'bin' && n.op === 'AND' ? [...conjuncts(n.l), ...conjuncts(n.r)] : [n]);

// ── SQLite ────────────────────────────────────────────────────────────────────

const sqlStr = (s: string) => `'${s.replace(/'/g, "''")}'`;
const sqlNum = (v: number) => (v === Infinity ? '1e999' : v === -Infinity ? '-1e999' : String(v));
const quoteId = (s: string) => (/^[a-z_][a-z0-9_]*$/.test(s) && !SQLITE_KEYWORDS.has(s) ? s : `"${s}"`);
const SQLITE_KEYWORDS = new Set(['position', 'order', 'group', 'key', 'action', 'match', 'end', 'default', 'check', 'index', 'values', 'when', 'case', 'to', 'at']);
export const sqliteId = quoteId;

/** SQLite has no regex: an anchored pattern of literals, classes and quantifiers (with one level of alternation) becomes GLOB and length tests. */
export function regexToSqlite(x: string, pattern: string): string {
  if (!pattern.startsWith('^') || !pattern.endsWith('$')) throw new Error(`unanchored regex ${pattern}`);
  const body = pattern.slice(1, -1);
  return alternatives(body)
    .map((alt) => `(${seqToSqlite(x, alt)})`)
    .join(' OR ');
}

/** Expand `a(b|c)d` into ['abd', 'acd'] (one group level). */
function alternatives(body: string): string[] {
  const open = body.indexOf('(');
  if (open < 0) return [body];
  const close = body.indexOf(')', open);
  const pre = body.slice(0, open);
  const post = body.slice(close + 1);
  return body
    .slice(open + 1, close)
    .split('|')
    .flatMap((mid) => alternatives(pre + mid + post));
}

interface Atom {
  glob: string; // one GLOB character: a literal or a [class]
  min: number;
  max: number; // Infinity for +
}

function atoms(seq: string): Atom[] {
  const out: Atom[] = [];
  let i = 0;
  while (i < seq.length) {
    let glob: string;
    if (seq[i] === '[') {
      const j = seq.indexOf(']', i);
      glob = seq.slice(i, j + 1).replace('[^', '[^');
      i = j + 1;
    } else if (seq[i] === '\\') {
      glob = globLiteral(seq[i + 1]!);
      i += 2;
    } else if ('.*+?{}|()'.includes(seq[i]!)) {
      throw new Error(`regex construct "${seq[i]}" not supported in ${seq}`);
    } else {
      glob = globLiteral(seq[i]!);
      i++;
    }
    let min = 1;
    let max = 1;
    if (seq[i] === '+') {
      max = Infinity;
      i++;
    } else if (seq[i] === '{') {
      const j = seq.indexOf('}', i);
      const [a, b] = seq.slice(i + 1, j).split(',');
      min = Number(a);
      max = b === undefined ? min : Number(b);
      i = j + 1;
    }
    out.push({ glob, min, max });
  }
  return out;
}

const globLiteral = (ch: string) => ('*?['.includes(ch) ? `[${ch}]` : ch);

/** One alternative: fixed atoms expand into GLOB characters; at most one variable atom becomes a substring test. */
function seqToSqlite(x: string, seq: string): string {
  const as = atoms(seq);
  const variable = as.filter((a) => a.min !== a.max);
  if (variable.length > 1) throw new Error(`regex ${seq}: more than one variable-length part`);
  if (variable.length === 0) return `${x} GLOB ${sqlStr(as.map((a) => a.glob.repeat(a.min)).join(''))}`;
  const v = variable[0]!;
  const at = as.indexOf(v);
  const pre = as.slice(0, at).map((a) => a.glob.repeat(a.min)).join('');
  const post = as.slice(at + 1).map((a) => a.glob.repeat(a.min)).join('');
  const preLen = as.slice(0, at).reduce((s, a) => s + a.min, 0);
  const postLen = as.slice(at + 1).reduce((s, a) => s + a.min, 0);
  const lenMin = preLen + postLen + v.min;
  const parts = [`${x} GLOB ${sqlStr(`${pre}${v.glob.repeat(v.min)}*${post}`)}`, `length(${x}) >= ${lenMin}`];
  if (v.max !== Infinity) parts.push(`length(${x}) <= ${preLen + postLen + v.max}`);
  const neg = v.glob.startsWith('[') ? `[^${v.glob.slice(1)}` : `[^${v.glob}]`;
  parts.push(`substr(${x}, ${preLen + 1}, length(${x}) - ${preLen + postLen}) NOT GLOB ${sqlStr(`*${neg}*`)}`);
  return parts.join(' AND ');
}

const likeToGlob = (p: string) => p.replace(/[*?[]/g, (c) => `[${c}]`).replace(/%/g, '*').replace(/_/g, '?');

export function toSqlite(n: Node): string {
  const s = (x: Node): string => toSqlite(x);
  switch (n.k) {
    case 'col':
      return quoteId(n.name);
    case 'str':
      return sqlStr(n.v);
    case 'num':
      return sqlNum(n.v);
    case 'bool':
      return n.v ? '1' : '0';
    case 'null':
      return 'NULL';
    case 'cast':
      if (['text', 'uuid', 'double precision', 'real', 'integer', 'smallint', 'bigint'].includes(n.type)) return s(n.e);
      throw new Error(`cast to ${n.type} has no SQLite form`);
    case 'call':
      switch (n.fn) {
        case 'char_length':
          return `length(${s(n.args[0]!)})`;
        case 'btrim':
          if (n.args.length !== 1) throw new Error('btrim with characters');
          return `trim(${s(n.args[0]!)}, ' ')`;
        case 'lower':
          return `lower(${s(n.args[0]!)})`;
        case 'coalesce':
          return `coalesce(${n.args.map(s).join(', ')})`;
        case 'num_nonnulls':
          return `(${n.args.map((a) => `(${s(a)} IS NOT NULL)`).join(' + ')})`;
        case 'trunc':
          return `CAST(${s(n.args[0]!)} AS INTEGER)`;
        case 'split_part': {
          const [x, d, i] = n.args;
          if (d?.k !== 'str' || i?.k !== 'num' || i.v !== 1) throw new Error('split_part: only field 1 of a literal delimiter');
          const xs = s(x!);
          return `(CASE WHEN instr(${xs}, ${sqlStr(d.v)}) > 0 THEN substr(${xs}, 1, instr(${xs}, ${sqlStr(d.v)}) - 1) ELSE ${xs} END)`;
        }
        default:
          throw new Error(`function ${n.fn} is outside the constraint grammar`);
      }
    case 'bin': {
      if (n.op === '~') {
        if (n.r.k !== 'str') throw new Error('regex with a non-literal pattern');
        return `(${regexToSqlite(s(n.l), n.r.v)})`;
      }
      if (n.op === '!~') {
        if (n.r.k !== 'str') throw new Error('regex with a non-literal pattern');
        return `(NOT (${regexToSqlite(s(n.l), n.r.v)}))`;
      }
      if (n.op === '~~' || n.op === '!~~') {
        if (n.r.k !== 'str') throw new Error('like with a non-literal pattern');
        return `(${s(n.l)} ${n.op === '~~' ? 'GLOB' : 'NOT GLOB'} ${sqlStr(likeToGlob(n.r.v))})`;
      }
      const iv = intervalSeconds(n);
      if (iv != null) return `strftime('%Y-%m-%dT%H:%M:%fZ', ${s(n.l)}, '+${iv} seconds')`;
      const op = n.op === 'AND' || n.op === 'OR' ? n.op : n.op;
      if (!['AND', 'OR', '=', '<>', '<', '>', '<=', '>=', '&', '||', '+', '-', '*', '/'].includes(op)) throw new Error(`operator ${op}`);
      return `(${s(n.l)} ${op} ${s(n.r)})`;
    }
    case 'not':
      return `(NOT ${s(n.e)})`;
    case 'isnull':
      return `(${s(n.e)} IS ${n.not ? 'NOT ' : ''}NULL)`;
    case 'any':
      return `(${s(n.l)} IN (${n.list.map(s).join(', ')}))`;
    case 'case':
      return `(CASE ${n.whens.map(([c, v]) => `WHEN ${s(c)} THEN ${s(v)}`).join(' ')}${n.else ? ` ELSE ${s(n.else)}` : ''} END)`;
    case 'localDate':
      return `date(${s(n.ts)}, printf('%+d minutes', ${s(n.off)}))`;
    case 'attz':
      throw new Error('AT TIME ZONE outside the local-date form');
  }
}

// ── TypeScript evaluator (three-valued, as SQL) ───────────────────────────────

/** Column types matter for comparisons: timestamps compare as instants, uuids case-insensitively. */
export type ColType = string;

export function toTs(n: Node, ref: (col: string) => string, types: Record<string, ColType>): string {
  const t = (x: Node) => toTs(x, ref, types);
  const typeOf = (x: Node): ColType | null =>
    x.k === 'col' ? (types[x.name] ?? null) : x.k === 'cast' ? x.type : x.k === 'localDate' ? 'date' : intervalSeconds(x) != null ? 'epoch ms' : null;
  const operand = (x: Node, other: Node) => {
    if (typeOf(x) === 'epoch ms') return t(x);
    const ty = typeOf(x) ?? typeOf(other);
    if (ty === 'timestamp with time zone') return `sql.ts(${t(x)})`;
    if (ty === 'uuid') return `sql.uuid(${t(x)})`;
    return t(x);
  };
  switch (n.k) {
    case 'col':
      return ref(n.name);
    case 'str':
      return JSON.stringify(n.v);
    case 'num':
      return n.v === Infinity ? 'Infinity' : n.v === -Infinity ? '-Infinity' : String(n.v);
    case 'bool':
      return String(n.v);
    case 'null':
      return 'null';
    case 'cast':
      if (n.type === 'text' || n.type === 'uuid') return typeOf(n.e) === 'uuid' ? `sql.uuid(${t(n.e)})` : t(n.e);
      if (['double precision', 'real', 'integer', 'smallint', 'bigint'].includes(n.type)) return t(n.e);
      throw new Error(`cast to ${n.type} has no evaluator`);
    case 'call':
      switch (n.fn) {
        case 'char_length':
          return `sql.len(${t(n.args[0]!)})`;
        case 'btrim':
          return `sql.btrim(${t(n.args[0]!)})`;
        case 'lower':
          return `sql.lower(${t(n.args[0]!)})`;
        case 'coalesce':
          return `sql.coalesce(${n.args.map(t).join(', ')})`;
        case 'num_nonnulls':
          return `sql.numNonNulls(${n.args.map(t).join(', ')})`;
        case 'split_part':
          return `sql.splitPart(${n.args.map(t).join(', ')})`;
        case 'trunc':
          return `sql.trunc(${t(n.args[0]!)})`;
        default:
          throw new Error(`function ${n.fn} is outside the constraint grammar`);
      }
    case 'bin':
      switch (n.op) {
        case 'AND':
          return `sql.and(${t(n.l)}, ${t(n.r)})`;
        case 'OR':
          return `sql.or(${t(n.l)}, ${t(n.r)})`;
        case '=':
          return `sql.eq(${operand(n.l, n.r)}, ${operand(n.r, n.l)})`;
        case '<>':
          return `sql.not(sql.eq(${operand(n.l, n.r)}, ${operand(n.r, n.l)}))`;
        case '<':
          return `sql.lt(${operand(n.l, n.r)}, ${operand(n.r, n.l)})`;
        case '>':
          return `sql.lt(${operand(n.r, n.l)}, ${operand(n.l, n.r)})`;
        case '<=':
          return `sql.not(sql.lt(${operand(n.r, n.l)}, ${operand(n.l, n.r)}))`;
        case '>=':
          return `sql.not(sql.lt(${operand(n.l, n.r)}, ${operand(n.r, n.l)}))`;
        case '~':
        case '!~': {
          if (n.r.k !== 'str') throw new Error('regex with a non-literal pattern');
          const m = `sql.re(${t(n.l)}, new RegExp(${JSON.stringify(n.r.v)}))`;
          return n.op === '~' ? m : `sql.not(${m})`;
        }
        case '~~':
        case '!~~': {
          if (n.r.k !== 'str') throw new Error('like with a non-literal pattern');
          const m = `sql.like(${t(n.l)}, ${JSON.stringify(n.r.v)})`;
          return n.op === '~~' ? m : `sql.not(${m})`;
        }
        case '&':
          return `sql.band(${t(n.l)}, ${t(n.r)})`;
        case '||':
          return `sql.concat(${t(n.l)}, ${t(n.r)})`;
        case '+': {
          const iv = intervalSeconds(n);
          if (iv != null) return `sql.add(sql.ts(${t(n.l)}), ${iv * 1000})`;
          return `sql.add(${t(n.l)}, ${t(n.r)})`;
        }
        case '-':
          return `sql.sub(${t(n.l)}, ${t(n.r)})`;
        case '*':
          return `sql.mul(${t(n.l)}, ${t(n.r)})`;
        default:
          throw new Error(`operator ${n.op} has no evaluator`);
      }
    case 'not':
      return `sql.not(${t(n.e)})`;
    case 'isnull':
      return n.not ? `(${t(n.e)} != null)` : `(${t(n.e)} == null)`;
    case 'any':
      return `sql.in(${t(n.l)}, [${n.list.map(t).join(', ')}])`;
    case 'case':
      return n.whens.reduceRight((acc, [c, v]) => `(${t(c)} === true ? ${t(v)} : ${acc})`, n.else ? t(n.else) : 'null');
    case 'localDate':
      return `sql.localDate(${t(n.ts)}, ${t(n.off)})`;
    case 'attz':
      throw new Error('AT TIME ZONE outside the local-date form');
  }
}
