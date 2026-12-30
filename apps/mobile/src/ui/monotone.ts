/** A point of a plot, in its own units: across, down. */
export type Point = readonly [x: number, y: number];

/**
 * The curve through these points, a piece from each to the next, as SVG path commands. It goes through every point and
 * never above or below the two it joins (a monotone cubic: M. Steffen, 1990, Astron. Astrophys. 239, 443), so it shows
 * no value that was not logged: it turns only at a point, and equal neighbours are joined flat. Points go left to right.
 */
export function curvePieces(points: readonly Point[]): string[] {
  const last = points.length - 1;
  const wide = (i: number) => points[i + 1]![0] - points[i]![0];
  // Two at the same place across are joined straight up or down; the curve arrives and leaves level.
  const steep = (i: number) => (wide(i) > 0 ? (points[i + 1]![1] - points[i]![1]) / wide(i) : 0);
  const inner = (i: number) => {
    const [a, b] = [steep(i - 1), steep(i)];
    if (a * b <= 0) return 0;
    const mean = (a * wide(i) + b * wide(i - 1)) / (wide(i - 1) + wide(i));
    return Math.sign(a) * Math.min(Math.abs(a), Math.abs(b), Math.abs(mean) / 2) * 2;
  };
  // At an end, what continues the piece's own bend.
  const slope = (i: number): number => {
    if (last < 2) return steep(0);
    if (i === 0) return wide(0) > 0 ? (3 * steep(0) - inner(1)) / 2 : 0;
    if (i === last) return wide(last - 1) > 0 ? (3 * steep(last - 1) - inner(last - 1)) / 2 : 0;
    return inner(i);
  };
  return points.slice(1).map(([x, y], i) => {
    const [x0, y0] = points[i]!;
    const third = (x - x0) / 3;
    return `C${x0 + third},${y0 + slope(i) * third} ${x - third},${y - slope(i + 1) * third} ${x},${y}`;
  });
}
