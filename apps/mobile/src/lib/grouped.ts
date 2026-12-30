/** Rows by a key, each list and the keys in the order they come. */
export function grouped<R, K, V = R>(rows: Iterable<R>, key: (r: R) => K, value: (r: R) => V = (r) => r as unknown as V): Map<K, V[]> {
  const out = new Map<K, V[]>();
  for (const r of rows) {
    const k = key(r);
    const list = out.get(k);
    if (list) list.push(value(r));
    else out.set(k, [value(r)]);
  }
  return out;
}
