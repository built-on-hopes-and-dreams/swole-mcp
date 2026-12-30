import assert from 'node:assert/strict';
import { test } from 'node:test';
import { curvePieces, type Point } from './monotone';

/** Points along a piece from `from`, as it is drawn. */
function along(from: Point, piece: string): Point[] {
  const [a, b, c] = piece.slice(1).split(' ').map((p) => p.split(',').map(Number)) as [number[], number[], number[]];
  return Array.from({ length: 101 }, (_, i) => {
    const u = i / 100;
    const v = 1 - u;
    const at = (k: 0 | 1) => v ** 3 * from[k] + 3 * v * v * u * a[k]! + 3 * v * u * u * b[k]! + u ** 3 * c[k]!;
    return [at(0), at(1)];
  });
}

const CASES: Record<string, Point[]> = {
  'a sudden jump': [[0, 80], [10, 81], [20, 80.5], [30, 20], [40, 21], [50, 20]],
  'a flat stretch, then a climb': [[0, 50], [10, 50], [20, 50], [30, 10]],
  'days apart, unevenly': [[0, 5], [1, 40], [90, 38], [91, 0], [200, 60]],
  'up and down each time': [[0, 0], [10, 100], [20, 0], [30, 100]],
  'two on one day': [[0, 10], [10, 30], [10, 60], [20, 20]],
  'two points': [[0, 10], [30, 70]],
};

for (const [name, points] of Object.entries(CASES))
  test(`the curve goes through every point and never past the two it joins: ${name}`, () => {
    const pieces = curvePieces(points);
    assert.equal(pieces.length, points.length - 1);
    pieces.forEach((piece, i) => {
      const [p, q] = [points[i]!, points[i + 1]!];
      const drawn = along(p, piece);
      assert.deepEqual(drawn.at(-1), [q[0], q[1]]);
      let before = p[0];
      for (const [x, y] of drawn) {
        assert.ok(y >= Math.min(p[1], q[1]) - 1e-9 && y <= Math.max(p[1], q[1]) + 1e-9, `${y} between ${p[1]} and ${q[1]}`);
        assert.ok(x >= before - 1e-9, 'never back in time');
        before = x;
      }
    });
  });

test('the curve bends smoothly: it leaves a point the way it came', () => {
  const pieces = curvePieces([[0, 0], [10, 10], [30, 50], [40, 55]]);
  const [first, second] = pieces.map((p) => p.slice(1).split(' ').map((q) => q.split(',').map(Number)));
  const into = (first![2]![1]! - first![1]![1]!) / (first![2]![0]! - first![1]![0]!);
  const out = (second![0]![1]! - 10) / (second![0]![0]! - 10);
  assert.ok(Math.abs(into - out) < 1e-9);
});

test('one point or none has no curve', () => {
  assert.deepEqual(curvePieces([]), []);
  assert.deepEqual(curvePieces([[1, 1]]), []);
});
