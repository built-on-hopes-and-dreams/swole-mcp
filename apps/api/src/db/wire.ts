// Rows on the wire (build spec §5.3): a row read as `to_jsonb(t)` becomes the shape its generated
// codec takes, timestamps as their canonical instant (ISO 8601 UTC with milliseconds), dates as YYYY-MM-DD, bigints as
// numbers and bytea as base64, then parsed by the codec, so nothing leaves the API unchecked.
import { ROW, SCHEMA, canonicalInstant, type RowTable } from '@swole/shared';

export function toWire<T extends RowTable>(table: T, json: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const c of SCHEMA[table].columns) {
    const v = json[c.name];
    if (v === null || v === undefined) out[c.name] = null;
    else if (c.type === 'timestamp with time zone') out[c.name] = canonicalInstant(String(v));
    else if (c.type === 'bytea') out[c.name] = Buffer.from(String(v).replace(/^\\x/, ''), 'hex').toString('base64');
    else out[c.name] = v;
  }
  return ROW[table].parse(out);
}
