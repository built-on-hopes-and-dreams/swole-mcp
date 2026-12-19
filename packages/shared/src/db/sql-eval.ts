/**
 * SQL's three-valued logic in TypeScript, for the CHECK constraints `npm run db:gen` writes into
 * `rows.gen.ts` (build spec §10.3). Each helper behaves as its Postgres counterpart does on the
 * values a row codec sees: null propagates, a CHECK passes unless it is false, `char_length` counts
 * code points, `btrim` trims spaces only, timestamps compare as instants and uuids case-insensitively.
 */
type V = unknown;
type B = boolean | null;

const isNull = (v: V): v is null | undefined => v === null || v === undefined;

export const sql = {
  and: (a: V, b: V): B => (a === false || b === false ? false : isNull(a) || isNull(b) ? null : true),
  or: (a: V, b: V): B => (a === true || b === true ? true : isNull(a) || isNull(b) ? null : false),
  not: (a: V): B => (isNull(a) ? null : !a),
  eq: (a: V, b: V): B => (isNull(a) || isNull(b) ? null : a === b),
  lt: (a: V, b: V): B => (isNull(a) || isNull(b) ? null : (a as number | string) < (b as number | string)),
  in: (a: V, list: readonly V[]): B => (isNull(a) ? null : list.includes(a)),
  len: (s: V): number | null => (isNull(s) ? null : [...String(s)].length),
  btrim: (s: V): string | null => (isNull(s) ? null : String(s).replace(/^ +| +$/g, '')),
  lower: (s: V): string | null => (isNull(s) ? null : String(s).toLowerCase()),
  coalesce: (...vs: V[]): V => vs.find((v) => !isNull(v)) ?? null,
  numNonNulls: (...vs: V[]): number => vs.filter((v) => !isNull(v)).length,
  splitPart: (s: V, d: V, n: V): string | null => (isNull(s) || isNull(d) || isNull(n) ? null : (String(s).split(String(d))[Number(n) - 1] ?? '')),
  re: (s: V, r: RegExp): B => (isNull(s) ? null : r.test(String(s))),
  like: (s: V, pattern: string): B => {
    if (isNull(s)) return null;
    const re = new RegExp(`^${pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '[\\s\\S]*').replace(/_/g, '[\\s\\S]')}$`, 'u');
    return re.test(String(s));
  },
  band: (a: V, b: V): number | null => (isNull(a) || isNull(b) ? null : Number(BigInt(a as number) & BigInt(b as number))),
  concat: (a: V, b: V): string | null => (isNull(a) || isNull(b) ? null : String(a) + String(b)),
  add: (a: V, b: V): number | null => (isNull(a) || isNull(b) ? null : (a as number) + (b as number)),
  sub: (a: V, b: V): number | null => (isNull(a) || isNull(b) ? null : (a as number) - (b as number)),
  trunc: (a: V): number | null => (isNull(a) ? null : Math.trunc(a as number)),
  mul: (a: V, b: V): number | null => (isNull(a) || isNull(b) ? null : (a as number) * (b as number)),
  /** A timestamp as epoch milliseconds, so instants written with different offsets compare correctly. */
  ts: (s: V): number | null => (isNull(s) ? null : Date.parse(String(s))),
  uuid: (s: V): string | null => (isNull(s) ? null : String(s).toLowerCase()),
  /** The civil date at instant `t` in a UTC offset of `offMin` minutes (the generated `day` columns). */
  localDate: (t: V, offMin: V): string | null =>
    isNull(t) || isNull(offMin) ? null : new Date(Date.parse(String(t)) + Number(offMin) * 60_000).toISOString().slice(0, 10),
};
