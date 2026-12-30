import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RADAR_AXES } from '@swole/shared';
import { TEXT_MAX, cornerAt, radarLayout } from './radarLayout';

/** About how wide the words are at a text size (13 pt, bold). */
const boxesAt = (scale: number) => RADAR_AXES.map((a) => ({ width: a.label.length * 6.6 * scale, height: 34 * scale }));
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.01, `${a} is not ${b}`);
const GAP = 8;

for (const [width, scale] of [[280, 1], [280, TEXT_MAX], [320, 1], [360, TEXT_MAX]] as const)
  test(`words stand one distance from their corners, mirrored and inside, ${width} wide at ${scale}x text`, () => {
    const boxes = boxesAt(scale);
    const n = boxes.length;
    const l = radarLayout(boxes, width, GAP);
    boxes.forEach((b, i) => {
      const { x, y } = l.labels[i]!;
      const [dx, dy] = cornerAt(i, n);
      const [px, py] = [l.cx + dx * l.r, l.cy + dy * l.r];
      const outX = Math.max(x - px, 0, px - (x + b.width));
      const outY = Math.max(y - py, 0, py - (y + b.height));
      near(Math.hypot(outX, outY), GAP);
      assert.ok(x >= -0.01 && x + b.width <= width + 0.01, `${RADAR_AXES[i]!.label} passes the edge`);
      assert.ok(y >= -0.01 && y + b.height <= l.height + 0.01);
      if (i > 0) near(y, l.labels[n - i]!.y);
      else near(x + b.width / 2, l.cx);
    });
    boxes.forEach((a, i) =>
      boxes.forEach((b, j) => {
        if (j <= i) return;
        const [p, q] = [l.labels[i]!, l.labels[j]!];
        assert.ok(p.x + a.width <= q.x || q.x + b.width <= p.x || p.y + a.height <= q.y || q.y + b.height <= p.y, `${RADAR_AXES[i]!.label} lies on ${RADAR_AXES[j]!.label}`);
      }),
    );
  });
