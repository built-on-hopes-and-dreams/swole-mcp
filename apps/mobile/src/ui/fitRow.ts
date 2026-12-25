/**
 * How a row holds its values, all at one size: each gets an equal share, or the room it needs when that is more, and
 * only a row too narrow for them all makes them smaller, every one by the same factor.
 */
export function fitRow(needs: readonly number[], width: number, gap: number) {
  const room = width - gap * (needs.length - 1);
  const scale = Math.min(1, room / needs.reduce((a, n) => a + n, 0));
  return { scale, needs: needs.map((n) => n * scale) };
}
